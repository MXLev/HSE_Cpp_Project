# Зависимости и лицензии

## Что требуется для запуска

Готовая программа предназначена для macOS 12 или новее на Apple Silicon. Она использует AppKit, системный WebKit, среду выполнения Objective-C и libSystem, включая Grand Central Dispatch. Всё это уже есть в macOS. Никакие запросы к провайдерам карт, шрифтов, персонажей или аналитики не выполняются.

## Сторонние компоненты

В архиве есть локальные копии всех используемых библиотек. Ссылки на сайты в таблице указывают происхождение файлов. При сборке и запуске они не открываются.

| Компонент | Версия | Назначение | Лицензия в проекте |
| --- | --- | --- | --- |
| [nlohmann/json](https://github.com/nlohmann/json/releases/tag/v3.12.0) | 3.12.0 | JSON для команд, карты и сохранений. Один заголовок `third_party/json.hpp` | [MIT](../third_party/JSON-LICENSE) |
| [cpp-httplib](https://github.com/yhirose/cpp-httplib/releases/tag/v0.24.0) | 0.24.0 | Локальный стенд `orbit-server`, исключён из обычной сборки для Mac | [MIT](../third_party/HTTPLIB-LICENSE) |
| [Vue](https://github.com/vuejs/core/releases/tag/v3.5.48) | 3.5.48 | Компоненты интерфейса. Готовая production-сборка `assets/lib/vue.global.prod.js` | [MIT](../assets/lib/VUE-LICENSE) |
| [Lucide](https://www.npmjs.com/package/lucide-static/v/1.94.0) | 1.94.0 | Контурные SVG-пиктограммы в `assets/js/icons.js` | [ISC и MIT для унаследованных пиктограмм](../assets/lib/LUCIDE-LICENSE) |
| [Onest](https://github.com/google/fonts/tree/main/ofl/onest) | 2.001 | Основной текст, реплики и элементы управления | [SIL OFL 1.1](../assets/fonts/ONEST-LICENSE) |
| [Manrope](https://github.com/google/fonts/tree/main/ofl/manrope) | 4.505 | Заголовки, суммы и числовые показатели | [SIL OFL 1.1](../assets/fonts/MANROPE-LICENSE) |

Вариативные шрифты получены из репозитория Google Fonts и упакованы в WOFF2 с помощью FontTools. Сохранены кириллица, знак рубля и ось насыщенности. Перечисленные в лицензиях уведомления также включены в ресурсы `Orbit.app` для поставляемых с ним компонентов.

## Графика и звук

Город вымышленный. Граф дорог, подписи, маркеры и дневное и ночное оформление созданы для Orbit. Карты поставляются в виде готовых WebP-текстур и таблицы координат `assets/city.json`. Для подготовки графики использовалась программная отрисовка Skia. Знак Orbit, робот-диспетчер и маркеры машин выполнены в SVG. Портреты пассажиров и иллюстрации автомобилей созданы для игры с помощью генератора изображений OpenAI и собраны в два локальных атласа. Генератор изображений и серверы ИИ в работе приложения не участвуют.

Звуки синтезируются Web Audio API из коротких последовательностей тонов. Настройки звука сохраняются в профиле. Установка музыкальных библиотек и аудиофайлов не требуется.

## Сборочные инструменты

- На Mac достаточно Apple Clang с поддержкой C++20 и SDK macOS из Command Line Tools или Xcode. Скрипт `Build.command` использует встроенные в macOS `xcrun`, `ditto`, `plutil`, `lipo` и `codesign`.
- Для второго способа сборки, CTest и нагрузочного теста нужен CMake 3.18 или новее. Ninja можно заменить стандартным генератором Unix Makefiles.
- Поставляемая ARM64-сборка подготовлена на Linux кросс-компилятором Zig 0.14.1 в режиме C++20 и компоновщиком LLVM 19 для macOS. Статические библиотеки libc++, libc++abi и compiler-rt связаны с исполняемым файлом. Их уведомления находятся в `Contents/Resources/toolchain`. Для подписи ad hoc использован apple-codesign 0.29.0. Сборка из исходников на самом Mac использует системную стандартную библиотеку и подпись Apple `codesign`.
- Вспомогательные инструменты проверки в Linux, включая WebKitGTK, Xvfb и Chromium, нужны только разработчику для соответствующих измерений.

## Веб-сборка

- Браузерная версия проверена с [Emscripten 3.1.69](https://github.com/emscripten-core/emscripten/tree/3.1.69). Уведомления для [Emscripten](../web/EMSCRIPTEN-LICENSE), [musl](../web/MUSL-LICENSE), [libc++](../web/LIBCXX-LICENSE) и [libc++abi](../web/LIBCXXABI-LICENSE) попадают в каталог `lib` статического сайта.
- Node.js 18+ нужен для формирования сайта. Скрипт упаковки использует только встроенные модули. Тесты дополнительно используют [fake-indexeddb 6](https://github.com/dumbmatter/fakeIndexedDB) под лицензией Apache-2.0 и [jsdom 26.1.0](https://github.com/jsdom/jsdom) под лицензией MIT. В сборку игры эти зависимости не входят.
- Для проверки касаний, поворотов и автономного запуска в Chromium используется [Playwright](https://github.com/microsoft/playwright) под лицензией Apache-2.0. Он устанавливается отдельно для браузерных тестов.
