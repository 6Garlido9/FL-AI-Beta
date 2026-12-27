#pragma once

#include "public.sdk/source/vst/vstaudioeffect.h"

namespace Steinberg::Vst {

class FLAIAssistantProcessor final : public AudioEffect {
public:
    FLAIAssistantProcessor();

    static FUnknown* createInstance(void*) {
        return static_cast<IAudioProcessor*>(new FLAIAssistantProcessor());
    }

    tresult PLUGIN_API initialize(FUnknown* context) SMTG_OVERRIDE;
    tresult PLUGIN_API setProcessing(TBool state) SMTG_OVERRIDE;
    tresult PLUGIN_API canProcessSampleSize(int32 symbolicSampleSize) SMTG_OVERRIDE;
    tresult PLUGIN_API process(ProcessData& data) SMTG_OVERRIDE;
};

} // namespace Steinberg::Vst
