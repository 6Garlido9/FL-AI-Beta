#pragma once

#include "public.sdk/source/vst/vsteditcontroller.h"

namespace Steinberg::Vst {

class FLAIAssistantController final : public EditControllerEx1 {
public:
    static FUnknown* createInstance(void*) {
        return static_cast<IEditController*>(new FLAIAssistantController());
    }

    tresult PLUGIN_API initialize(FUnknown* context) SMTG_OVERRIDE;
    IPlugView* PLUGIN_API createView(FIDString name) SMTG_OVERRIDE;
    tresult PLUGIN_API setParamNormalized(ParamID tag, ParamValue value) SMTG_OVERRIDE;

private:
    void openProducerConsole();
};

} // namespace Steinberg::Vst
