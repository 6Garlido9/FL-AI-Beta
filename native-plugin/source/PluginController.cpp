#include "PluginController.h"

#include "PluginIds.h"
#include "pluginterfaces/base/ustring.h"
#include "vstgui/plugin-bindings/vst3editor.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <string>

#if defined(_WIN32)
#include <windows.h>
#include <shellapi.h>
#endif

namespace Steinberg::Vst {

tresult PLUGIN_API FLAIAssistantController::initialize(FUnknown* context) {
    const auto result = EditControllerEx1::initialize(context);
    if (result != kResultOk) return result;

    parameters.addParameter(new RangeParameter(
        STR16("Bridge Tempo"), kBridgeTempoId, STR16("BPM"),
        40.0, 240.0, 120.0, 200, ParameterInfo::kCanAutomate));
    parameters.addParameter(STR16("Open FL//AI Console"), nullptr, 1, 0,
        ParameterInfo::kCanAutomate, kOpenConsoleId);
    return kResultOk;
}

IPlugView* PLUGIN_API FLAIAssistantController::createView(FIDString name) {
    if (name != nullptr && std::strcmp(name, ViewType::kEditor) == 0) {
        return new VSTGUI::VST3Editor(this, "view", "FLAI.uidesc");
    }
    return nullptr;
}

tresult PLUGIN_API FLAIAssistantController::setParamNormalized(ParamID tag, ParamValue value) {
    if (tag == kOpenConsoleId && value >= 0.5) {
        openProducerConsole();
        value = 0.0;
    }
    return EditControllerEx1::setParamNormalized(tag, value);
}

void FLAIAssistantController::openProducerConsole() {
    const auto* tempoParameter = getParameterObject(kBridgeTempoId);
    const auto bpm = tempoParameter
        ? static_cast<int>(std::lround(tempoParameter->toPlain(getParamNormalized(kBridgeTempoId))))
        : 120;
    const auto safeBpm = std::clamp(bpm, 40, 240);
    const std::string url = "http://127.0.0.1:47173/?bpm=" + std::to_string(safeBpm);

#if defined(_WIN32)
    ShellExecuteA(nullptr, "open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
#endif
}

} // namespace Steinberg::Vst
