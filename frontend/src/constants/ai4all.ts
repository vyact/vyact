export const AI4ALL_MODELS = ['Kakao', 'SKT'] as const;
export type Ai4AllModel = typeof AI4ALL_MODELS[number];

export function ai4AllModel(value?: string): Ai4AllModel {
    return AI4ALL_MODELS.find(model => model === value) ?? AI4ALL_MODELS[0];
}

export const ai4AllLabel = (model: string) => model === 'SKT' ? 'ai4all.skt' : 'ai4all.kakao';
export const ai4AllDefaultHeader = (model: string) => model === 'SKT' ? 'Cookie' : 'Authorization';
