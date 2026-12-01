// Advocate verification (M3, R15). Adapters list candidates; an officer confirms (G1).
export { createManualAdapter, createMockAdapter } from './adapters';
export { choiceRequired, confirmVerification, previewScreening } from './confirm';
export type { AdvocateValues, Choice, Confirmation, RecordValues, Respondent } from './confirm';
export { JUDICIARY_ADVOCATES_URL, LSK_SEARCH_URL, MANUAL_LINKS } from './manual-links';
export { searchRegister } from './match';
export { MOCK_REGISTER } from './mock-register';
export { admissionKey, nameFits, nameTokens } from './normalize';
export * from './types';
