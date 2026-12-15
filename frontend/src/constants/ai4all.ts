export const AI4ALL_MODELS = ['Kakao', 'SKT', 'KT'] as const;
export type Ai4AllModel = typeof AI4ALL_MODELS[number];

export function ai4AllModel(value?: string): Ai4AllModel {
    return AI4ALL_MODELS.find(model => model === value) ?? AI4ALL_MODELS[0];
}

const defaultHeaders = {Kakao: 'Authorization', SKT: 'Cookie', KT: ''} as const;
export const ai4AllLabel = (model: string) => `ai4all.${ai4AllModel(model).toLowerCase()}`;
export const ai4AllDefaultHeader = (model: string) => defaultHeaders[ai4AllModel(model)];
