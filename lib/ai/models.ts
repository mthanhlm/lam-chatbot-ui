export const DEFAULT_CHAT_MODEL = "minimax/MiniMax-M2.7";

export const titleModel = {
  id: "minimax/MiniMax-M2.7-highspeed",
  name: "MiniMax M2.7 Highspeed",
  provider: "minimax",
  description: "Fast model for title generation",
};

export type ModelCapabilities = {
  tools: boolean;
  vision: boolean;
  reasoning: boolean;
};

export type ChatModel = {
  id: string;
  name: string;
  provider: string;
  description: string;
  capabilities: ModelCapabilities;
};

export const chatModels: ChatModel[] = [
  {
    id: "minimax/MiniMax-M2.7",
    name: "MiniMax M2.7",
    provider: "minimax",
    description: "Flagship MiniMax model with reasoning and tool use",
    capabilities: { tools: true, vision: false, reasoning: true },
  },
  {
    id: "minimax/MiniMax-M2.7-highspeed",
    name: "MiniMax M2.7 Highspeed",
    provider: "minimax",
    description: "Fast variant of MiniMax M2.7",
    capabilities: { tools: true, vision: false, reasoning: true },
  },
  {
    id: "minimax/MiniMax-M2.5",
    name: "MiniMax M2.5",
    provider: "minimax",
    description: "MiniMax model M2.5",
    capabilities: { tools: true, vision: false, reasoning: true },
  },
  {
    id: "minimax/MiniMax-M2.1",
    name: "MiniMax M2.1",
    provider: "minimax",
    description: "MiniMax model M2.1",
    capabilities: { tools: true, vision: false, reasoning: true },
  },
  {
    id: "minimax/MiniMax-M2",
    name: "MiniMax M2",
    provider: "minimax",
    description: "MiniMax model M2",
    capabilities: { tools: true, vision: false, reasoning: true },
  },
];

export function getCapabilities(): Promise<Record<string, ModelCapabilities>> {
  return Promise.resolve(
    Object.fromEntries(chatModels.map((m) => [m.id, m.capabilities]))
  );
}

export function getActiveModels(): ChatModel[] {
  return chatModels;
}

export const allowedModelIds = new Set(chatModels.map((m) => m.id));

export const modelsByProvider = chatModels.reduce(
  (acc, model) => {
    if (!acc[model.provider]) {
      acc[model.provider] = [];
    }
    acc[model.provider].push(model);
    return acc;
  },
  {} as Record<string, ChatModel[]>
);
