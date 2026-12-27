cmake_minimum_required(VERSION 3.25)
project(FLAIAssistantNative VERSION 0.3.1 LANGUAGES C CXX)

set(SMTG_CREATE_PLUGIN_LINK OFF CACHE BOOL "Build into this workspace, without installing" FORCE)
set(SMTG_ENABLE_VST3_PLUGIN_EXAMPLES OFF CACHE BOOL "Skip unrelated SDK examples" FORCE)
set(SMTG_ENABLE_VST3_HOSTING_EXAMPLES OFF CACHE BOOL "Skip unrelated SDK examples" FORCE)
set(SMTG_ENABLE_VSTGUI_SUPPORT ON CACHE BOOL "Use Steinberg VSTGUI for the native editor" FORCE)

set(VST3_SDK_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../VST3SDK" CACHE PATH "Path to Steinberg's VST3 SDK")
if(NOT EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../../VST3SDK/CMakeLists.txt")
    message(FATAL_ERROR "VST3 SDK not found. Clone the official Steinberg SDK into the workspace beside BeatBuddyAI.")
endif()

add_subdirectory("${VST3_SDK_ROOT}" "${CMAKE_BINARY_DIR}/vst3sdk")
add_subdirectory(source)
