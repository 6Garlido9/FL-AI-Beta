set(plugin_sources
    PluginProcessor.cpp
    PluginProcessor.h
    PluginController.cpp
    PluginController.h
    PluginEntry.cpp
    PluginIds.h
    PluginVersion.h
    resources/FLAI.uidesc
)

smtg_add_vst3plugin(FLAIAssistant ${plugin_sources})
smtg_target_configure_version_file(FLAIAssistant)

target_compile_features(FLAIAssistant PRIVATE cxx_std_17)
target_compile_definitions(FLAIAssistant PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_link_libraries(FLAIAssistant PRIVATE sdk vstgui_support shell32)
smtg_target_add_plugin_resources(FLAIAssistant RESOURCES resources/FLAI.uidesc)

if(SMTG_WIN)
    target_sources(FLAIAssistant PRIVATE "${VST3_SDK_ROOT}/public.sdk/source/main/dllmain.cpp")
endif()
