export { ExplanationPlayer, type AskResult, type PlayerOptions, type VoiceChoice } from "./player.js";
export { ClipSpeech, PiperSpeech, WebSpeech, clampVolume, pickVoice, type CheckResult, type LoadProgress, type PiperOptions, type SpeechDriver, type SpeechResult, type Utterance, type VoiceInfo } from "./speech.js";
export * from "./model.js";
export { ElevenLabsSpeech, elevenLabsVoice, mountElevenLabsSettings, explainError, loadSettings as loadElevenLabsSettings, speechRequest, type ElevenLabsChoiceOptions, type ElevenLabsSettings } from "./elevenlabs.js";
export { compileExpression, expressionError } from "./mathexpr.js";
