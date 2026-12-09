# Audiogram Data Standard Support Matrix

Markdown review copy of the filled `.doc` beside this file. The PDF review copy was dropped because ingest-guard blocks PDFs. Date this report was completed: 2026-11-19. Checked against master `268aaf6d`.

A box is `[x]` when the `.doc` ticks it and `[ ]` when it does not. On Speech Reception Threshold, Speech Most Comfortable, and Speech Uncomfortable, the signal-type list prints `All` where the other rows print `All Below`. That ticked first choice is the All Below selection.

## Native formats

- [ ] This software natively reads format 100 Audiograms
- [ ] This software natively reads format 200 Audiograms
- [x] This software natively reads format 500 Audiograms
- [x] This software natively reads format 502 Audiograms

Other Info: Live Noah ES harvest and audiogram event fetches request `dataFmt=502` for audiograms (`DataTypeCode=1`) and `dataFmt=500` for other action types. Records first stored in formats 100, 200, and 500 are read as served by Noah ES (and `ConvertedFromDataStandard` is displayed in the audiogram dialog footer when present).

## Tone Threshold

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All Below
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [x] HL
- [x] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible on AudiogramChart under the all-on display key. dB SPL and unrecognized weighting stay off the dB HL chart (QVR-204). Masked thresholds are marked as masked: when Masked is absent, a finite MaskingLevel or MaskingDBLevel (including 0) sets the flag; MaskingFrequency alone does not. Numeric tone masking levels are shown in point hover tooltips and in the compact Tone Masking Levels table below the chart when masking is enabled; applied speech masking levels are shown inline in AudiogramSpeechTable. Unmasked bone conduction uses ANSI/ASHA chevrons with a horizontal ear offset; masked bone conduction uses brackets. Tone MCL and tone UCL are M and U marks; the dashed comfort line breaks across non-threshold statuses and out-of-domain levels. Audiometer make, model and calibration from ToneNotes are shown beside the chart. The frequencies used for tone averages are parsed and not drawn on AudiogramChart or AudiogramSpeechTable. Normal, AlwaysResponse, and NoResponse plot as thresholds; CouldNotTest, DidNotTest, NotMeasurable, and Unrecognized show as stacked per-ear status markers below 120 dB with curve attribution, not as thresholds. Format 500 Weber and additional masking are read and listed in AudiogramSpeechTable. Format 502 Weber (`WeberPoints`) and nested `AdditionalMaskingPoint` entries (on tone and speech points) are projected and rendered alongside primary points on AudiogramChart and AudiogramSpeechTable when present in the XML (live Noah ES audiogram fetches request `dataFmt=502`). Speech table rows are keyed by ear, stimulus, transducer, aided or unaided, and quiet vs. in-noise. Speech sections whose StimulusSignalOutput is Unknown or NoSignalOutput are not projected. SupplementaryData is not kept on the parsed audiogram. Transducer model is not read. Quiver labels each curve headphone, insert, bone or sound field from Signal Output. All Below on signal type and presentation type means accepted and kept, not interpreted. The default frequency axis is 125 Hz to 8 kHz; when a plotted HL point is above 8 kHz the axis stretches to 16 kHz, and above 16 kHz to 20 kHz; points above 20 kHz do not stretch the axis and are clipped with no out-of-range marker (QVR-219).

## Uncomfortable Level

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All Below
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [x] HL
- [x] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible as the U mark on AudiogramChart when the level is hearing level. dB SPL and unrecognized weighting stay off the dB HL chart (QVR-204).

## Most Comfortable

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All Below
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [x] HL
- [x] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible as the M mark on AudiogramChart when the level is hearing level. dB SPL and unrecognized weighting stay off the dB HL chart (QVR-204). The v2 draft said this row was not read.

## Speech Discrimination

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All Below
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [ ] HL
- [ ] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible in AudiogramSpeechTable. Speech levels are not unit-checked.

## Speech Reception Threshold

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [ ] HL
- [ ] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible in AudiogramSpeechTable. Speech levels are not unit-checked. The signal-type list on this row prints All where the other rows print All Below; that first choice is the All Below selection.

## Speech Most Comfortable

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [ ] HL
- [ ] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible in AudiogramSpeechTable. The v2 draft said this row was not read. Speech levels are not unit-checked. The signal-type list on this row prints All where the other rows print All Below; that first choice is the All Below selection.

## Speech Uncomfortable

Supported: [x]. Visible: [x].

Signal Output:

- [ ] All Below
- [ ] Unknown
- [ ] NoSignalOutput
- [x] AirConductorLeft
- [x] AirConductorRight
- [x] AirConductorBinaural
- [x] BoneConductorLeft
- [x] BoneConductorRight
- [x] BoneConductorBinaural
- [x] FreeFieldLeft
- [x] FreeFieldRight
- [x] FreeFieldBinaural
- [x] InsertPhoneLeft
- [x] InsertPhoneRight
- [x] InsertPhoneBinaural
- [ ] User Defined

Signal Type:

- [x] All
- [ ] Unknown
- [ ] NoSignalApplied
- [ ] PureTone
- [ ] Warble
- [ ] NarrowBandNoise
- [ ] SpeechNoise
- [ ] WhiteNoise
- [ ] PinkNoise
- [ ] AuxiliarySignal
- [ ] Microphone
- [ ] User Defined

Presentation Type:

- [x] All Below
- [ ] Unknown
- [ ] NoPresentationType
- [ ] Continuous
- [ ] PulsedPresentation
- [ ] Alternating
- [ ] AmplitudeModulated
- [ ] StepwiseFrequencyModulated
- [ ] Impulse
- [ ] SiSiSignal
- [ ] User Defined

Transducer Type:

- [x] All Below
- [ ] Unknown
- [ ] NoTransducerType
- [ ] TDH39
- [ ] HDA200
- [ ] EARTONE3A
- [ ] DT48
- [ ] TDH49
- [ ] B71
- [ ] B72
- [ ] Beoton
- [ ] Holmberg
- [ ] User Defined

dB Weighting:

- [ ] All Below
- [x] Unknown
- [ ] NodBWeighting
- [ ] HL
- [ ] SPL
- [ ] ABS
- [ ] CSL
- [ ] User Defined

Other Info: Visible in AudiogramSpeechTable. The v2 draft said this row was not read. Speech levels are not unit-checked. The signal-type list on this row prints All where the other rows print All Below; that first choice is the All Below selection.
