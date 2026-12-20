cmake_minimum_required(VERSION 3.20)
project(WGR LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)

# ── WebView2 NuGet package ──────────────────────────────────────
# Expect WebView2 SDK to be extracted to deps/
# Run: nuget install Microsoft.Web.WebView2 -Version 1.0.4402.50 -OutputDirectory deps
# Or use build.ps1 which downloads it automatically.
set(WV2_DIR "${CMAKE_SOURCE_DIR}/deps/Microsoft.Web.WebView2.1.0.4402.50")
set(WV2_INCLUDE "${WV2_DIR}/build/native/include")
set(WV2_LIB_DIR "${WV2_DIR}/build/native/x64")
set(WV2_LOADER "${WV2_DIR}/build/native/x64/WebView2LoaderStatic.lib")

option(DRIZZLE_CLASSIC "Build the original flat viewer" OFF)
if(NOT DRIZZLE_CLASSIC)
  find_package(Python3 3.10 REQUIRED COMPONENTS Interpreter)
  set(GLOBE "${CMAKE_SOURCE_DIR}/prototypes/direct-radar")
  set(EXE "${CMAKE_CURRENT_BINARY_DIR}/Drizzle.exe")
  file(GLOB GLOBE_JS CONFIGURE_DEPENDS "${GLOBE}/*.js" "${GLOBE}/windows/*.js")
  add_custom_command(
    OUTPUT "${EXE}"
    COMMAND "${Python3_EXECUTABLE}" "${GLOBE}/windows/build.py"
            --output "${EXE}" --build-dir "${CMAKE_CURRENT_BINARY_DIR}/mrww-build"
    DEPENDS ${GLOBE_JS} "${GLOBE}/globe.html" "${GLOBE}/imagery/catalog.js"
            "${GLOBE}/pack_assets.py" "${GLOBE}/capture-sirocco.py" "${GLOBE}/windows/build.py"
            "${GLOBE}/windows/version.rc" "${GLOBE}/windows/host.cpp"
            "${GLOBE}/windows/portable_profile.h"
            "${CMAKE_SOURCE_DIR}/Assets/mrww.ico" "${CMAKE_SOURCE_DIR}/app.manifest"
            "${WV2_LOADER}" "${WV2_INCLUDE}/WebView2.h"
    COMMENT "Building Drizzle Worldwide for Windows x64"
    VERBATIM
  )
  add_custom_target(WRG ALL DEPENDS "${EXE}")
  install(PROGRAMS "${EXE}" DESTINATION .)
  return()
endif()

# ── Compress assets before resource compilation ──────────────────
set(COMPRESS_SCRIPT "${CMAKE_SOURCE_DIR}/compress_assets.cmake")
set(COMPRESSED_HTML "${CMAKE_SOURCE_DIR}/Assets/radar-map.html.compressed")
set(COMPRESSED_JSON "${CMAKE_SOURCE_DIR}/Assets/us-states.geo.json.compressed")

add_custom_command(
  OUTPUT ${COMPRESSED_HTML} ${COMPRESSED_JSON}
  COMMAND ${CMAKE_COMMAND} -P ${COMPRESS_SCRIPT}
  DEPENDS "${COMPRESS_SCRIPT}"
          "${CMAKE_SOURCE_DIR}/Assets/radar-map.html"
          "${CMAKE_SOURCE_DIR}/Assets/us-states.geo.json"
  WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
  COMMENT "Compressing web assets..."
)
add_custom_target(CompressAssets DEPENDS ${COMPRESSED_HTML} ${COMPRESSED_JSON})

add_executable(WRG WIN32
  main.cpp
  WeatherGlance.rc
)
add_dependencies(WRG CompressAssets)
set_target_properties(WRG PROPERTIES OUTPUT_NAME "Drizzle")

# Recompile the .rc when any file embedded through it changes.
set_property(SOURCE WeatherGlance.rc PROPERTY OBJECT_DEPENDS
  "${CMAKE_SOURCE_DIR}/Assets/radar.ico" "${COMPRESSED_HTML}" "${COMPRESSED_JSON}")

# Embed our app manifest via CMake's native manifest support
set(CMAKE_EXE_LINKER_FLAGS "${CMAKE_EXE_LINKER_FLAGS} /MANIFEST:NO")
target_sources(WRG PRIVATE app.manifest)

target_include_directories(WRG PRIVATE "${WV2_INCLUDE}")
target_link_libraries(WRG PRIVATE "${WV2_LOADER}" user32 ole32 oleaut32 gdi32 shell32 shlwapi advapi32 urlmon cabinet)

# Minimize exe size (Release only — these conflict with Debug /RTC1)
target_compile_options(WRG PRIVATE
  $<$<CONFIG:Release>:/O1 /GL>
  $<$<CONFIG:MinSizeRel>:/O1 /GL>
)
target_link_options(WRG PRIVATE
  $<$<OR:$<CONFIG:Release>,$<CONFIG:MinSizeRel>>:/LTCG /OPT:REF /OPT:ICF>
)

# ── Install target: produces a clean shippable folder ────────────
# Usage: cmake --install out/build/x64-Release --prefix dist
install(TARGETS WRG RUNTIME DESTINATION .)
