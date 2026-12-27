#include "PluginProcessor.h"
#include "PluginIds.h"

#include "pluginterfaces/base/ustring.h"

#include <algorithm>
#include <cstdint>

namespace Steinberg::Vst {

namespace {

template <typename Sample>
void copyAudioBus(AudioBusBuffers& output, const AudioBusBuffers* input, int32 sampleCount,
                  Sample** outputChannels, Sample** inputChannels) {
    std::uint64_t outputSilenceFlags = 0;

    for (int32 channel = 0; channel < output.numChannels; ++channel) {
        auto* destination = outputChannels ? outputChannels[channel] : nullptr;
        auto* source = input && inputChannels && channel < input->numChannels
            ? inputChannels[channel]
            : nullptr;
        const bool inputIsSilent = !source || (channel < 64 &&
            (input->silenceFlags & (std::uint64_t{1} << channel)) != 0);

        if (destination) {
            if (inputIsSilent) {
                std::fill_n(destination, sampleCount, Sample{});
            } else {
                std::copy_n(source, sampleCount, destination);
            }
        }

        if ((!destination || inputIsSilent) && channel < 64) {
            outputSilenceFlags |= std::uint64_t{1} << channel;
        }
    }

    output.silenceFlags = outputSilenceFlags;
}

} // namespace

FLAIAssistantProcessor::FLAIAssistantProcessor() {
    setControllerClass(FLAIAssistantControllerUID);
}

tresult PLUGIN_API FLAIAssistantProcessor::initialize(FUnknown* context) {
    const auto result = AudioEffect::initialize(context);
    if (result != kResultOk) return result;

    addAudioInput(STR16("Stereo Input"), SpeakerArr::kStereo);
    addAudioOutput(STR16("Stereo Output"), SpeakerArr::kStereo);
    return kResultOk;
}

tresult PLUGIN_API FLAIAssistantProcessor::setProcessing(TBool) {
    return kResultOk;
}

tresult PLUGIN_API FLAIAssistantProcessor::canProcessSampleSize(int32 symbolicSampleSize) {
    return symbolicSampleSize == kSample32 || symbolicSampleSize == kSample64 ? kResultTrue : kResultFalse;
}

tresult PLUGIN_API FLAIAssistantProcessor::process(ProcessData& data) {
    if (data.numOutputs < 1 || data.outputs == nullptr || data.numSamples <= 0) return kResultOk;

    auto& output = data.outputs[0];
    const auto* input = data.numInputs > 0 && data.inputs != nullptr ? &data.inputs[0] : nullptr;

    if (data.symbolicSampleSize == kSample32) {
        copyAudioBus(output, input, data.numSamples, output.channelBuffers32,
                     input ? input->channelBuffers32 : nullptr);
    } else if (data.symbolicSampleSize == kSample64) {
        copyAudioBus(output, input, data.numSamples, output.channelBuffers64,
                     input ? input->channelBuffers64 : nullptr);
    }

    return kResultOk;
}

} // namespace Steinberg::Vst
