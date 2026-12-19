cmake_minimum_required(VERSION 3.18)
if(CMAKE_HOST_APPLE AND NOT CMAKE_TOOLCHAIN_FILE MATCHES "Emscripten")
  if(NOT DEFINED CMAKE_OSX_ARCHITECTURES)
    set(CMAKE_OSX_ARCHITECTURES arm64 CACHE STRING "Target Apple Silicon")
  endif()
  if(NOT DEFINED CMAKE_OSX_DEPLOYMENT_TARGET)
    set(CMAKE_OSX_DEPLOYMENT_TARGET 12.0 CACHE STRING "Deployment target")
  endif()
endif()
project(Orbit VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

add_library(orbit_core
  src/city.cpp
  src/characters.cpp
  src/game.cpp
  src/orders.cpp
  src/economy.cpp
  src/validation.cpp
  src/presentation.cpp
  src/session.cpp
  src/save_file.cpp
)
target_include_directories(orbit_core PUBLIC src)
target_include_directories(orbit_core SYSTEM PUBLIC third_party)
if(MSVC)
  add_compile_options(/utf-8 /W4 /permissive-)
  target_compile_options(orbit_core PRIVATE /utf-8 /W4 /permissive-)
else()
  target_compile_options(orbit_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

file(GLOB_RECURSE ORBIT_ASSETS CONFIGURE_DEPENDS "${PROJECT_SOURCE_DIR}/assets/*")

if(EMSCRIPTEN)
  # Include C++ exception handling for the JSON, file and save validators.
  target_compile_options(orbit_core PRIVATE -fexceptions)
  add_executable(orbit-engine web/entry.cpp)
  target_link_libraries(orbit-engine PRIVATE orbit_core)
  target_compile_options(orbit-engine PRIVATE -fexceptions)
  target_link_options(orbit-engine PRIVATE
    --no-entry -fexceptions
    -sMODULARIZE=1 -sEXPORT_NAME=createOrbit -sENVIRONMENT=worker,node
    -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=2097152 -sFORCE_FILESYSTEM=1
    -sEXPORTED_RUNTIME_METHODS=FS,cwrap
    --embed-file "${PROJECT_SOURCE_DIR}/assets/city.json@/city.json")
  set_property(TARGET orbit-engine APPEND PROPERTY LINK_DEPENDS "${PROJECT_SOURCE_DIR}/assets/city.json")
  return()
endif()

if(APPLE)
  add_executable(Orbit MACOSX_BUNDLE src/macos.cpp)
  target_compile_options(Orbit PRIVATE -fblocks)
  target_link_libraries(Orbit PRIVATE orbit_core "-framework AppKit" "-framework WebKit" objc)
  set_target_properties(Orbit PROPERTIES
    MACOSX_BUNDLE_INFO_PLIST "${PROJECT_SOURCE_DIR}/packaging/Info.plist"
    XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY "-"
    XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "studio.orbit.dispatch")
  set_property(TARGET Orbit APPEND PROPERTY LINK_DEPENDS "${ORBIT_ASSETS}")
  add_custom_command(TARGET Orbit POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_directory "${PROJECT_SOURCE_DIR}/assets"
            "$<TARGET_BUNDLE_DIR:Orbit>/Contents/Resources"
    COMMAND codesign --force --sign - --timestamp=none "$<TARGET_BUNDLE_DIR:Orbit>"
    COMMAND codesign --verify --strict "$<TARGET_BUNDLE_DIR:Orbit>"
    VERBATIM)
  option(ORBIT_SERVER "Build the optional loopback browser version" OFF)
else()
  option(ORBIT_SERVER "Build the loopback browser version" ON)
endif()

if(ORBIT_SERVER)
  find_package(Threads REQUIRED)
  add_executable(orbit-server src/server.cpp)
  target_link_libraries(orbit-server PRIVATE orbit_core Threads::Threads)
  if(WIN32)
    target_link_libraries(orbit-server PRIVATE ws2_32)
  endif()
  set_property(TARGET orbit-server APPEND PROPERTY LINK_DEPENDS "${ORBIT_ASSETS}")
  add_custom_command(TARGET orbit-server POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_directory "${PROJECT_SOURCE_DIR}/assets"
            "$<TARGET_FILE_DIR:orbit-server>/assets"
    VERBATIM)
endif()

include(CTest)
if(BUILD_TESTING)
  add_executable(orbit-benchmark tests/benchmark.cpp)
  target_link_libraries(orbit-benchmark PRIVATE orbit_core)
  # Opt in to a long playthrough including disk writes and process-like restarts.
  add_executable(orbit-endurance EXCLUDE_FROM_ALL tests/endurance.cpp)
  target_link_libraries(orbit-endurance PRIVATE orbit_core)
  foreach(test IN ITEMS city core game characters)
    add_executable(orbit-test-${test} tests/${test}.cpp)
    target_link_libraries(orbit-test-${test} PRIVATE orbit_core)
    add_test(NAME orbit-${test} COMMAND orbit-test-${test} "${PROJECT_SOURCE_DIR}/assets")
  endforeach()
  if(APPLE)
    option(ORBIT_MACOS_SMOKE "Test native WebKit (requires a graphical desktop)" OFF)
    if(ORBIT_MACOS_SMOKE)
      add_test(NAME orbit-macos COMMAND "$<TARGET_FILE:Orbit>" --smoke-test)
      set_tests_properties(orbit-macos PROPERTIES TIMEOUT 30)
    endif()
  endif()
endif()
