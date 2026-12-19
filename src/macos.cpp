// Apple Silicon host. All game state lives in Session, including the clock.
// The UI uses only the system AppKit, libdispatch and WebKit frameworks.
#include "save_file.hpp"
#include "session.hpp"
#include "ui_probe.hpp"

#include <dispatch/dispatch.h>
#include <objc/message.h>
#include <objc/runtime.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>

// Keep direct references to these public classes so the linker cannot drop
// the two frameworks when it dead-strips unused dependencies.
extern "C" objc_class OrbitApplicationClass asm("_OBJC_CLASS_$_NSApplication");
extern "C" objc_class OrbitWebViewClass asm("_OBJC_CLASS_$_WKWebView");
extern "C" id const NSAppearanceNameDarkAqua;
extern "C" id const NSAppearanceNameAqua;

namespace {

// objc_msgSend requires the *exact* non-variadic ABI of each selector. CGFloat,
// NSInteger and NSUInteger on macOS arm64 are double, long and unsigned long.
struct Point { double x, y; };
struct Size { double width, height; };
struct Rect { Point origin; Size size; };
static_assert(sizeof(Rect) == 32 && sizeof(long) == 8);

template<class Result = id, class... Args>
Result send(id receiver, const char* selector, Args... args) {
    using Function = Result (*)(id, SEL, Args...);
    return reinterpret_cast<Function>(objc_msgSend)(receiver, sel_registerName(selector), args...);
}
id cls(const char* name) { return reinterpret_cast<id>(objc_getClass(name)); }
id string(const char* s) { return send(cls("NSString"), "stringWithUTF8String:", s); }
using ScriptReply = void (^)(id, id);
// Earlier versions marked the prompt on display. Only an explicit decision counts.
constexpr char tutorialKey[] = "OrbitTutorialDecidedV2";

struct Pool {
    id value = send(cls("NSAutoreleasePool"), "new");
    ~Pool() { send<void>(value, "drain"); }
};

// AppKit and WebKit retain their peers for the lifetime of the single window.
// Session is created, called and destroyed exclusively on the serial queue.
struct Host {
    id app{}, window{}, web{}, indexURL{}, rootURL{};
    bool ready = false, active = true, closing = false;
    bool smoke = false, profile = false;
    bool tutorialDecided = false, firstReply = true;
    std::chrono::steady_clock::time_point started;
    unsigned generation = 0;
    std::chrono::steady_clock::time_point lastReload{};
    dispatch_queue_t queue{};
    std::filesystem::path assets;
    std::unique_ptr<orbit::Session> session;
} host;

void shutdownEngine() {
    if (host.closing) return;
    host.closing = true;
    if (!host.queue) return;
    // Drain accepted actions before the final save. Worker callbacks are always
    // asynchronous on the main queue, so this cannot deadlock with a reply.
    dispatch_sync_f(host.queue, nullptr, [](void*) { host.session.reset(); });
    dispatch_release(host.queue);
    host.queue = nullptr;
}

[[noreturn]] void smokeResult(bool success, const char* message) {
    shutdownEngine();
    std::fprintf(success ? stdout : stderr, "Orbit UI %s: %s\n", success ? "OK" : "FAIL",
                 message ? message : "Unexpected WebKit response");
    std::exit(success ? EXIT_SUCCESS : EXIT_FAILURE);
}

void fatal(const char* reason) {
    if (host.closing) return;
    if (host.smoke) smokeResult(false, reason);
    id alert = send(cls("NSAlert"), "new");
    send<void>(alert, "setMessageText:", string("Не удалось запустить Orbit"));
    send<void>(alert, "setInformativeText:", string(reason));
    send(alert, "addButtonWithTitle:", string("Закрыть"));
    send<long>(alert, "runModal");
    send<void>(alert, "release");
    send<void>(host.app, "terminate:", id{});
}

struct Message {
    unsigned generation;
    std::string json;
};

void runScript(const char* body, id args = {}, ScriptReply done = {}) {
    send<void>(host.web, "callAsyncJavaScript:arguments:inFrame:inContentWorld:completionHandler:",
               string(body), args, id{}, send(cls("WKContentWorld"), "pageWorld"), done);
}

// Pass JSON as data, never interpolate strings from a save into JavaScript.
void deliver(void* context) {
    std::unique_ptr<Message> message(static_cast<Message*>(context));
    if (host.closing || message->generation != host.generation) return;
    Pool pool;
    id args = send(cls("NSDictionary"), "dictionaryWithObject:forKey:",
                   string(message->json.c_str()), string("snapshot"));
    // The local page requests init first. Supply the decision before resolving it.
    const bool notifyDecision = host.firstReply && (host.smoke || host.tutorialDecided);
    host.firstReply = false;
    runScript(notifyDecision
                  ? "window.orbitTutorialDecided=true; window.orbitReceive(JSON.parse(snapshot))"
                  : "window.orbitReceive(JSON.parse(snapshot))", args);
}

void process(void* context) {
    auto* message = static_cast<Message*>(context);
    try {
        if (!host.session) {
            const auto file = host.smoke ? std::filesystem::path{} : orbit::defaultSavePath();
            host.session = std::make_unique<orbit::Session>(host.assets, file);
        }
        message->json = host.session->request(message->json);
    } catch (const std::exception& e) {
        std::fprintf(stderr, "Orbit: %s\n", e.what());
        dispatch_async_f(dispatch_get_main_queue(), message, [](void* context) {
            std::unique_ptr<Message> failed(static_cast<Message*>(context));
            if (failed->generation == host.generation)
                fatal("Не удалось открыть сессию. Проверьте ресурсы игры.");
        });
        return;
    }
    dispatch_async_f(dispatch_get_main_queue(), message, deliver);
}

void receive(id, SEL, id, id message) {
    if (host.closing || send(message, "webView") != host.web ||
        !send<BOOL>(send(message, "frameInfo"), "isMainFrame")) return;
    id data = send(message, "body");
    if (!send<BOOL>(data, "isKindOfClass:", objc_getClass("NSString"))) return;
    id name = send(message, "name");
    if (send<BOOL>(name, "isEqualToString:", string("orbitTutorial"))) {
        if (!host.smoke && !host.tutorialDecided && send<BOOL>(data, "isEqualToString:", string("decided"))) {
            send<void>(send(cls("NSUserDefaults"), "standardUserDefaults"),
                       "setBool:forKey:", BOOL{true}, string(tutorialKey));
            host.tutorialDecided = true;
        }
        return;
    }
    const char* value = send<const char*>(data, "UTF8String");
    if (!value) return;
    if (send<BOOL>(name, "isEqualToString:", string("orbitTheme"))) {
        const auto mode = std::string_view(value);
        id style{};
        if (mode == "dark" || mode == "light")
            style = send(cls("NSAppearance"), "appearanceNamed:",
                         mode == "dark" ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua);
        send<void>(host.window, "setAppearance:", style);
        return;
    }
    dispatch_async_f(host.queue, new Message{host.generation, value}, process);
}

// Allow only the packaged entry point, including after a dropped URL or file.
using PolicyReply = void (^)(long);
void navigationPolicy(id, SEL, id, id action, PolicyReply reply) {
    id url = send(send(action, "request"), "URL");
    id hostname = send(url, "host");
    bool local = send<BOOL>(url, "isFileURL") &&
                 (!send<unsigned long>(hostname, "length") ||
                  send<BOOL>(hostname, "isEqualToString:", string("localhost"))) &&
                 send<BOOL>(send(url, "path"), "isEqualToString:", send(host.indexURL, "path"));
    reply(local ? 1 : 0); // WKNavigationActionPolicyAllow or Cancel.
}

void activityChanged(id, SEL, id) {
    if (!host.ready || host.closing) return;
    bool active = send<BOOL>(host.app, "isActive") && !send<BOOL>(host.app, "isHidden") &&
                  !send<BOOL>(host.window, "isMiniaturized");
    if (host.active == active) return;
    host.active = active;
    const char* event = active ? "window.dispatchEvent(new Event('orbit-active'))"
                               : "window.dispatchEvent(new Event('orbit-inactive'))";
    runScript(event);
}

void loadPage() {
    ++host.generation;
    host.firstReply = true;
    host.ready = false;
    host.active = true;
    send(host.web, "loadFileURL:allowingReadAccessToURL:", host.indexURL, host.rootURL);
}

void pageReady(id, SEL, id, id) {
    host.ready = true;
    activityChanged({}, {}, {});
    if (!host.smoke) return;

    // Run only under --smoke-test. Check the real DOM and IPC round trip in
    // the installed WebKit, including local fonts and sprite decoding.
    constexpr auto check = R"js(
        const until = performance.now() + 12000;
        const mounted = () => document.querySelector('[data-v-app]') &&
            document.querySelector('#app .workspace')?.getBoundingClientRect().width > 0 &&
            document.querySelector('.order-card') && document.querySelector('.dispatch-btn') &&
            document.querySelector('.city-map.loaded');
        while (!mounted() && performance.now() < until)
            await new Promise(resolve => setTimeout(resolve, 70));
        if (!mounted()) throw Error('Vue failed to mount the dispatcher');
        if (location.protocol !== 'file:' || !window.webkit?.messageHandlers?.orbit)
            throw Error('Missing local WebKit bridge');
        const reply = await window.orbitRequest({op:'state'});
        if (!reply.ok || reply.persistent || !reply.game?.orders?.length)
            throw Error('Expected a new in-memory session with orders');
        for (const name of ['Onest','Manrope']) {
            const faces = await document.fonts.load('600 16px "' + name + '"', 'Орбита Orbit');
            if (!faces.length || faces.some(face => face.status !== 'loaded'))
                throw Error('Missing local font ' + name);
        }
        for (const file of ['img/cars.webp','img/passengers.webp']) {
            const img = new Image();
            img.src = file;
            await img.decode();
        }
        return 'Vue, IPC, orders, fonts, sprites';
    )js";
    ScriptReply done = ^(id result, id error) {
        if (error) smokeResult(false, send<const char*>(send(error, "localizedDescription"), "UTF8String"));
        if (host.profile) {
            const auto elapsed = std::chrono::steady_clock::now() - host.started;
            std::printf("Orbit startup + UI checks: %.0f ms\n", std::chrono::duration<double, std::milli>(elapsed).count());
            std::fflush(stdout);
            runScript(orbit::uiProbe, {}, ^(id report, id failure) {
                if (failure) smokeResult(false, send<const char*>(send(failure, "localizedDescription"), "UTF8String"));
                smokeResult(send<BOOL>(report, "isKindOfClass:", objc_getClass("NSString")),
                            send<const char*>(send(report, "description"), "UTF8String"));
            });
            return;
        }
        smokeResult(send<BOOL>(result, "isKindOfClass:", objc_getClass("NSString")),
                    send<const char*>(send(result, "description"), "UTF8String"));
    };
    runScript(check, {}, done);
}

void pageFailed(id, SEL, id, id, id error) {
    // A blocked drop or jump must not close an already running game.
    if (!host.ready && send<long>(error, "code") != -999) // NSURLErrorCancelled
        fatal("Не удалось открыть интерфейс. Проверьте целостность пакета Orbit.app.");
}

void webProcessExited(id, SEL, id) {
    if (host.closing) return;
    const auto now = std::chrono::steady_clock::now();
    if (host.lastReload.time_since_epoch().count() && now - host.lastReload < std::chrono::seconds(30)) {
        fatal("WebKit дважды остановился. Перезапустите игру.");
        return;
    }
    host.lastReload = now;
    loadPage(); // Keep the live C++ session, reload just the local document.
}

id submenu(id bar, const char* title) {
    id item = send(bar, "addItemWithTitle:action:keyEquivalent:", string(title), SEL{}, string(""));
    id menu = send(send(cls("NSMenu"), "alloc"), "initWithTitle:", string(title));
    send<void>(item, "setSubmenu:", menu);
    send<void>(menu, "release");
    return menu;
}

BOOL menuEnabled(id, SEL, id) { return host.ready && !host.closing; }

void menuAction(id, SEL action, id) {
    if (!host.ready || host.closing) return;
    const char* command = action == sel_registerName("orbitSave:") ? "save" :
                          action == sel_registerName("orbitSettings:") ? "settings" : "help";
    id args = send(cls("NSDictionary"), "dictionaryWithObject:forKey:", string(command), string("section"));
    runScript("window.dispatchEvent(new CustomEvent('orbit-menu', {detail:section}))", args);
}

void setupMenu(id delegate) {
    constexpr unsigned long command = 1UL << 20, control = 1UL << 18;
    auto item = [](id menu, id target, const char* name, const char* action, const char* shortcut) {
        id i = send(menu, "addItemWithTitle:action:keyEquivalent:",
                    string(name), sel_registerName(action), string(shortcut));
        send<void>(i, "setTarget:", target);
        return i;
    };
    id bar = send(cls("NSMenu"), "new");
    id app = submenu(bar, "Orbit");
    item(app, host.app, "Об игре Orbit", "orderFrontStandardAboutPanel:", "");
    send<void>(app, "addItem:", send(cls("NSMenuItem"), "separatorItem"));
    item(app, delegate, "Настройки…", "orbitSettings:", ",");
    send<void>(app, "addItem:", send(cls("NSMenuItem"), "separatorItem"));
    item(app, host.app, "Скрыть Orbit", "hide:", "h");
    item(app, host.app, "Завершить Orbit", "terminate:", "q");
    item(submenu(bar, "Игра"), delegate, "Сохранить", "orbitSave:", "s");
    // Let AppKit route editing commands to the first responder. Without the
    // standard menu equivalents, WKWebView search fields miss Cmd+V and Cmd+A.
    id edit = submenu(bar, "Правка");
    item(edit, id{}, "Вырезать", "cut:", "x");
    item(edit, id{}, "Скопировать", "copy:", "c");
    item(edit, id{}, "Вставить", "paste:", "v");
    item(edit, id{}, "Выбрать всё", "selectAll:", "a");
    id window = submenu(bar, "Окно");
    item(window, host.window, "Свернуть", "performMiniaturize:", "m");
    id fullscreen = item(window, host.window, "Во весь экран", "toggleFullScreen:", "f");
    send<void>(fullscreen, "setKeyEquivalentModifierMask:", command | control);
    item(window, host.window, "Закрыть окно", "performClose:", "w");
    id help = submenu(bar, "Справка");
    item(help, delegate, "Как играть в Orbit", "orbitGuide:", "?");
    send<void>(host.app, "setMainMenu:", bar);
    send<void>(host.app, "setHelpMenu:", help);
    send<void>(bar, "release");
}

void launched(id delegate, SEL, id) try {
    host.rootURL = send(send(send(cls("NSBundle"), "mainBundle"), "resourceURL"), "retain");
    host.indexURL = send(send(host.rootURL, "URLByAppendingPathComponent:", string("index.html")), "retain");
    const char* path = send<const char*>(host.rootURL, "fileSystemRepresentation");
    if (!path || !std::filesystem::is_regular_file(std::filesystem::path(path) / "index.html")) {
        fatal("Нет файла Contents/Resources/index.html. Скопируйте Orbit.app целиком.");
        return;
    }
    host.assets = path;
    // Fail before presenting an empty window if a partial copy lost a script.
    for (const char* file : {"city.json", "bridge.js", "lib/vue.global.prod.js",
            "js/app.js", "js/dispatch.js", "js/fleet.js", "js/icons.js", "js/lesson.js", "js/map.js",
            "js/panels.js", "js/shared.js", "js/stats.js", "css/base.css", "css/dispatch.css",
            "css/lesson.css", "css/management.css", "css/map.css", "css/panels.css", "img/assist.svg",
            "img/cars.webp", "img/passengers.webp", "img/orbit.svg", "img/map-day.webp",
            "img/map-night.webp", "img/map-day-small.webp", "img/map-night-small.webp",
            "fonts/Manrope.woff2", "fonts/Onest.woff2"}) {
        if (!std::filesystem::is_regular_file(host.assets / file)) {
            std::string issue = std::string("Нет ресурса ") + file + ". Скопируйте Orbit.app целиком.";
            fatal(issue.c_str());
            return;
        }
    }
    if (!host.smoke)
        host.tutorialDecided = send<BOOL>(send(cls("NSUserDefaults"), "standardUserDefaults"),
                                          "boolForKey:", string(tutorialKey));
    host.queue = dispatch_queue_create("studio.orbit.dispatch.engine", DISPATCH_QUEUE_SERIAL);

    const Size screen = send<Rect>(send(cls("NSScreen"), "mainScreen"), "visibleFrame").size;
    const Size minimum{std::min(920.0, screen.width), std::min(600.0, std::max(400.0, screen.height - 44.0))};
    const Rect frame{{0, 0}, {std::clamp(screen.width - 24., minimum.width, 1500.),
                              std::clamp(screen.height - 52., minimum.height, 950.)}};
    constexpr unsigned long titled = 1, closable = 2, miniaturizable = 4, resizable = 8, buffered = 2;
    host.window = send(send(cls("NSWindow"), "alloc"), "initWithContentRect:styleMask:backing:defer:",
                       frame, titled | closable | miniaturizable | resizable, buffered, NO);
    send<void>(host.window, "setTitle:", string("Orbit"));
    send<void>(host.window, "setDelegate:", delegate);
    send<void>(host.window, "setContentMinSize:", minimum);
    send<void>(host.window, "setReleasedWhenClosed:", NO);
    send<void>(host.window, "setCollectionBehavior:", 1UL << 7); // FullScreenPrimary
    send<void>(host.window, "center");
    if (!host.smoke) send<BOOL>(host.window, "setFrameAutosaveName:", string("OrbitWindow"));

    id config = send(cls("WKWebViewConfiguration"), "new");
    send<void>(config, "setWebsiteDataStore:", send(cls("WKWebsiteDataStore"), "nonPersistentDataStore"));
    id controller = send(config, "userContentController");
    send<void>(controller, "addScriptMessageHandler:name:", delegate, string("orbit"));
    send<void>(controller, "addScriptMessageHandler:name:", delegate, string("orbitTheme"));
    send<void>(controller, "addScriptMessageHandler:name:", delegate, string("orbitTutorial"));
    host.web = send(send(reinterpret_cast<id>(&OrbitWebViewClass), "alloc"),
                    "initWithFrame:configuration:", frame, config);
    send<void>(config, "release");
    send<void>(host.web, "setNavigationDelegate:", delegate);
    send<void>(host.web, "setUnderPageBackgroundColor:", send(cls("NSColor"), "windowBackgroundColor"));
    send<void>(host.window, "setContentView:", host.web);
    setupMenu(delegate);
    send<void>(host.window, "makeKeyAndOrderFront:", id{});
    send<BOOL>(host.window, "makeFirstResponder:", host.web);
    send<void>(host.app, "activateIgnoringOtherApps:", YES);
    loadPage();
} catch (const std::exception& e) {
    std::fprintf(stderr, "Orbit: %s\n", e.what());
    fatal("Не удалось прочитать ресурсы Orbit.app.");
}

void terminating(id, SEL, id) {
    if (host.smoke) smokeResult(false, "Closed before test completion");
    shutdownEngine();
}

BOOL yes(id, SEL, id) { return YES; }

id createDelegate() {
    Class type = objc_allocateClassPair(objc_getClass("NSObject"), "OrbitWindowDelegate", 0);
    if (!type) throw std::runtime_error("Window delegate creation failed");
    for (const char* name : {"NSApplicationDelegate", "NSWindowDelegate", "NSMenuItemValidation",
                             "WKScriptMessageHandler", "WKNavigationDelegate"})
        if (auto* protocol = objc_getProtocol(name)) class_addProtocol(type, protocol);
    const auto bind = [type](const char* name, auto fn, const char* encoding = "v@:@") {
        if (!class_addMethod(type, sel_registerName(name), reinterpret_cast<IMP>(fn), encoding))
            throw std::runtime_error(name);
    };
    bind("applicationDidFinishLaunching:", launched);
    bind("applicationShouldTerminateAfterLastWindowClosed:", yes, "B@:@");
    bind("applicationSupportsSecureRestorableState:", yes, "B@:@");
    bind("applicationWillTerminate:", terminating);
    bind("validateMenuItem:", menuEnabled, "B@:@");
    for (const char* name : {"orbitSave:", "orbitSettings:", "orbitGuide:"}) bind(name, menuAction);
    for (const char* name : {"applicationDidBecomeActive:", "applicationDidResignActive:", "applicationDidHide:",
                             "applicationDidUnhide:", "windowDidMiniaturize:", "windowDidDeminiaturize:"})
        bind(name, activityChanged);
    bind("userContentController:didReceiveScriptMessage:", receive, "v@:@@");
    bind("webView:decidePolicyForNavigationAction:decisionHandler:", navigationPolicy, "v@:@@@?");
    bind("webView:didFinishNavigation:", pageReady, "v@:@@");
    bind("webView:didFailProvisionalNavigation:withError:", pageFailed, "v@:@@@");
    bind("webView:didFailNavigation:withError:", pageFailed, "v@:@@@");
    bind("webViewWebContentProcessDidTerminate:", webProcessExited);
    objc_registerClassPair(type);
    return send(reinterpret_cast<id>(type), "new");
}
} // namespace

int main(int argc, char** argv) try {
    host.started = std::chrono::steady_clock::now();
    Pool pool;
    host.profile = argc == 2 && std::string_view(argv[1]) == "--profile-ui";
    host.smoke = host.profile || (argc == 2 && std::string_view(argv[1]) == "--smoke-test");
    if (host.smoke)
        dispatch_after_f(dispatch_time(DISPATCH_TIME_NOW, (host.profile ? 45 : 20) * NSEC_PER_SEC), dispatch_get_main_queue(),
                         nullptr, [](void*) { smokeResult(false, "WebKit timed out"); });
    host.app = send(reinterpret_cast<id>(&OrbitApplicationClass), "sharedApplication");
    send<BOOL>(host.app, "setActivationPolicy:", 0L);
    id delegate = createDelegate();
    send<void>(host.app, "setDelegate:", delegate);
    send<void>(host.app, "run");
    send<void>(delegate, "release");
    return 0;
} catch (const std::exception& e) {
    std::fprintf(stderr, "Orbit: %s\n", e.what());
    return 1;
}
