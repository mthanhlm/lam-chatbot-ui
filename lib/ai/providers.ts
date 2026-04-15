import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3FunctionTool,
  LanguageModelV3Prompt,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import Anthropic from "@anthropic-ai/sdk";
import type {
  Base64ImageSource,
  ContentBlock,
  ContentBlockParam,
  ImageBlockParam,
  Message,
  MessageCreateParamsBase,
  MessageParam,
  RawMessageStreamEvent,
  ThinkingConfigParam,
  Tool,
  ToolChoice,
  ToolResultBlockParam,
  URLImageSource,
} from "@anthropic-ai/sdk/resources/messages/messages";
import { customProvider } from "ai";
import { isTestEnvironment } from "../constants";
import { titleModel } from "./models";

const anthropic = new Anthropic({
  baseURL: process.env.ANTHROPIC_BASE_URL ?? "https://api.minimax.io/anthropic",
  apiKey: process.env.ANTHROPIC_API_KEY ?? "",
});

const DEFAULT_MAX_OUTPUT_TOKENS = 2048;

function normalizeModelId(modelId: string): string {
  return modelId.startsWith("minimax/")
    ? modelId.slice("minimax/".length)
    : modelId;
}

function emptyUsage(): LanguageModelV3Usage {
  return {
    inputTokens: {
      total: undefined,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: undefined,
      text: undefined,
      reasoning: undefined,
    },
  };
}

function mapUsage(usage?: {
  input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  output_tokens?: number | null;
}): LanguageModelV3Usage {
  if (!usage) {
    return emptyUsage();
  }

  const noCache = usage.input_tokens ?? undefined;
  const cacheWrite = usage.cache_creation_input_tokens ?? undefined;
  const cacheRead = usage.cache_read_input_tokens ?? undefined;

  const inputParts = [noCache ?? 0, cacheWrite ?? 0, cacheRead ?? 0];
  const hasInputPart =
    noCache !== undefined ||
    cacheWrite !== undefined ||
    cacheRead !== undefined;

  const totalInput = hasInputPart
    ? inputParts.reduce((sum, value) => sum + value, 0)
    : undefined;

  const totalOutput = usage.output_tokens ?? undefined;

  return {
    inputTokens: {
      total: totalInput,
      noCache,
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: totalOutput,
      text: totalOutput,
      reasoning: undefined,
    },
  };
}

function mapFinishReason(
  raw: string | null | undefined
): LanguageModelV3FinishReason {
  switch (raw) {
    case "end_turn":
    case "stop_sequence":
      return { unified: "stop", raw };
    case "max_tokens":
      return { unified: "length", raw };
    case "tool_use":
      return { unified: "tool-calls", raw };
    case "refusal":
      return { unified: "content-filter", raw };
    case "pause_turn":
      return { unified: "other", raw };
    default:
      return { unified: "other", raw: raw ?? undefined };
  }
}

function stripUndefinedHeaders(headers?: Record<string, string | undefined>) {
  if (!headers) {
    return undefined;
  }

  const cleaned = Object.fromEntries(
    Object.entries(headers).filter(([, value]) => value !== undefined)
  ) as Record<string, string>;

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function toSupportedImageMediaType(
  mediaType: string
): "image/jpeg" | "image/png" | "image/gif" | "image/webp" {
  switch (mediaType) {
    case "image/jpeg":
    case "image/png":
    case "image/gif":
    case "image/webp":
      return mediaType;
    case "image/jpg":
      return "image/jpeg";
    default:
      return "image/png";
  }
}

function stringToImageSource(
  data: string,
  mediaType: string
): Base64ImageSource | URLImageSource | null {
  const dataUriMatch = data.match(/^data:([^;]+);base64,(.+)$/);

  if (dataUriMatch) {
    const [, uriMediaType, base64Data] = dataUriMatch;
    return {
      type: "base64",
      media_type: toSupportedImageMediaType(uriMediaType),
      data: base64Data,
    };
  }

  if (data.startsWith("http://") || data.startsWith("https://")) {
    return { type: "url", url: data };
  }

  if (data.startsWith("/")) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;

    if (appUrl) {
      return { type: "url", url: new URL(data, appUrl).toString() };
    }
  }

  return {
    type: "base64",
    media_type: toSupportedImageMediaType(mediaType),
    data,
  };
}

function filePartToAnthropicContent(part: {
  mediaType: string;
  data: Uint8Array | string | URL;
}): ImageBlockParam | null {
  if (!part.mediaType.startsWith("image/")) {
    return null;
  }

  const mediaType = toSupportedImageMediaType(part.mediaType);

  if (part.data instanceof URL) {
    return {
      type: "image",
      source: {
        type: "url",
        url: part.data.toString(),
      },
    };
  }

  if (typeof part.data === "string") {
    const source = stringToImageSource(part.data, mediaType);

    return source
      ? {
          type: "image",
          source,
        }
      : null;
  }

  return {
    type: "image",
    source: {
      type: "base64",
      media_type: mediaType,
      data: Buffer.from(part.data).toString("base64"),
    },
  };
}

function contentPartsToString(
  parts: Array<{ type: string; [key: string]: unknown }>
) {
  return parts
    .map((part) => {
      switch (part.type) {
        case "text":
          return String(part.text ?? "");
        case "file-data":
          return "[file-data]";
        case "file-url":
          return String(part.url ?? "");
        case "file-id":
          return "[file-id]";
        case "image-data":
          return "[image-data]";
        case "image-url":
          return String(part.url ?? "");
        case "image-file-id":
          return "[image-file-id]";
        default:
          return "[content]";
      }
    })
    .join("\n")
    .trim();
}

function toolResultOutputToAnthropic(
  output: { type: string; value?: unknown; reason?: string } = {
    type: "text",
    value: "",
  }
): {
  content: ToolResultBlockParam["content"];
  isError?: boolean;
} {
  switch (output.type) {
    case "text":
      return { content: String(output.value ?? "") };
    case "json":
      return { content: JSON.stringify(output.value ?? null) };
    case "error-text":
      return {
        content: String(output.value ?? "Tool execution failed"),
        isError: true,
      };
    case "error-json":
      return {
        content: JSON.stringify(output.value ?? null),
        isError: true,
      };
    case "execution-denied":
      return {
        content: output.reason ?? "Tool execution denied",
        isError: true,
      };
    case "content": {
      const value = Array.isArray(output.value)
        ? (output.value as Array<{ type: string; [key: string]: unknown }>)
        : [];
      const text = contentPartsToString(value);

      return {
        content: text || "Tool returned content",
      };
    }
    default:
      return { content: JSON.stringify(output.value ?? null) };
  }
}

function convertPrompt(prompt: LanguageModelV3Prompt): {
  messages: MessageParam[];
  system?: string;
} {
  const messages: MessageParam[] = [];
  const systemParts: string[] = [];

  for (const message of prompt) {
    if (message.role === "system") {
      systemParts.push(message.content);
      continue;
    }

    if (message.role === "user") {
      const content: ContentBlockParam[] = [];

      for (const part of message.content) {
        if (part.type === "text") {
          content.push({ type: "text", text: part.text });
          continue;
        }

        if (part.type === "file") {
          const filePart = filePartToAnthropicContent(part);

          if (filePart) {
            content.push(filePart);
          }
        }
      }

      if (content.length > 0) {
        messages.push({ role: "user", content });
      }

      continue;
    }

    if (message.role === "assistant") {
      const content: ContentBlockParam[] = [];

      for (const part of message.content) {
        if (part.type === "text") {
          content.push({ type: "text", text: part.text });
          continue;
        }

        if (part.type === "reasoning") {
          content.push({ type: "text", text: part.text });
          continue;
        }

        if (part.type === "tool-call") {
          content.push({
            type: "tool_use",
            id: part.toolCallId,
            name: part.toolName,
            input: part.input,
          });
        }
      }

      if (content.length > 0) {
        messages.push({ role: "assistant", content });
      }

      continue;
    }

    if (message.role === "tool") {
      const content: ContentBlockParam[] = [];

      for (const part of message.content) {
        if (part.type === "tool-result") {
          const toolResult = toolResultOutputToAnthropic(part.output as never);

          content.push({
            type: "tool_result",
            tool_use_id: part.toolCallId,
            content: toolResult.content,
            ...(toolResult.isError ? { is_error: true } : {}),
          });
          continue;
        }

        if (part.type === "tool-approval-response") {
          content.push({
            type: "text",
            text: part.approved
              ? "Tool execution approved"
              : `Tool execution denied${part.reason ? `: ${part.reason}` : ""}`,
          });
        }
      }

      if (content.length > 0) {
        messages.push({ role: "user", content });
      }
    }
  }

  const system = systemParts.join("\n\n").trim();

  return {
    messages,
    ...(system ? { system } : {}),
  };
}

function convertTools(tools: LanguageModelV3CallOptions["tools"]) {
  if (!tools) {
    return [];
  }

  return tools.flatMap((tool) => {
    if (tool.type !== "function") {
      return [];
    }

    const functionTool = tool as LanguageModelV3FunctionTool;

    return [
      {
        name: functionTool.name,
        description: functionTool.description,
        input_schema: functionTool.inputSchema as Tool["input_schema"],
      },
    ];
  });
}

function convertToolChoice(
  toolChoice: LanguageModelV3CallOptions["toolChoice"]
): ToolChoice | undefined {
  if (!toolChoice) {
    return undefined;
  }

  switch (toolChoice.type) {
    case "auto":
      return { type: "auto" };
    case "none":
      return { type: "none" };
    case "required":
      return { type: "any" };
    case "tool":
      return { type: "tool", name: toolChoice.toolName };
    default:
      return undefined;
  }
}

function convertThinking(
  options: LanguageModelV3CallOptions,
  maxTokens: number
): ThinkingConfigParam | undefined {
  const providerOptions = options.providerOptions?.anthropic as
    | {
        thinking?: { type?: "enabled" | "disabled"; budgetTokens?: number };
      }
    | undefined;

  if (!providerOptions?.thinking) {
    return undefined;
  }

  if (providerOptions.thinking.type === "disabled") {
    return { type: "disabled" };
  }

  if (providerOptions.thinking.type === "enabled") {
    const requestedBudget = providerOptions.thinking.budgetTokens ?? 1024;
    const normalizedBudget = Math.max(1024, requestedBudget);

    if (normalizedBudget >= maxTokens) {
      return { type: "disabled" };
    }

    return {
      type: "enabled",
      budget_tokens: normalizedBudget,
    };
  }

  return undefined;
}

function buildRequest(
  modelId: string,
  options: LanguageModelV3CallOptions,
  stream: boolean
): MessageCreateParamsBase {
  const { messages, system } = convertPrompt(options.prompt);
  const maxTokens = options.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const tools = convertTools(options.tools);
  const toolChoice = convertToolChoice(options.toolChoice);
  const thinking = convertThinking(options, maxTokens);

  const request: MessageCreateParamsBase = {
    model: modelId,
    messages,
    max_tokens: maxTokens,
    stream,
  };

  if (system) {
    request.system = system;
  }

  if (typeof options.temperature === "number") {
    request.temperature = options.temperature;
  }

  if (typeof options.topP === "number") {
    request.top_p = options.topP;
  }

  if (options.stopSequences?.length) {
    request.stop_sequences = options.stopSequences;
  }

  if (tools.length > 0) {
    request.tools = tools;
  }

  if (toolChoice) {
    request.tool_choice = toolChoice;
  }

  if (thinking) {
    request.thinking = thinking;
  }

  return request;
}

function mapResponseContent(content: ContentBlock[]): LanguageModelV3Content[] {
  const mappedContent: LanguageModelV3Content[] = [];

  for (const block of content) {
    if (block.type === "text") {
      mappedContent.push({ type: "text", text: block.text });
      continue;
    }

    if (block.type === "thinking") {
      mappedContent.push({ type: "reasoning", text: block.thinking });
      continue;
    }

    if (block.type === "tool_use") {
      mappedContent.push({
        type: "tool-call",
        toolCallId: block.id,
        toolName: block.name,
        input: JSON.stringify(block.input ?? {}),
      });
    }
  }

  return mappedContent;
}

function createLanguageModel(modelId: string): LanguageModelV3 {
  return {
    specificationVersion: "v3",
    provider: "anthropic-sdk",
    modelId,
    supportedUrls: {},
    async doGenerate(options) {
      const request = buildRequest(modelId, options, false);
      const response = (await anthropic.messages.create(request, {
        signal: options.abortSignal,
        headers: stripUndefinedHeaders(options.headers),
      })) as Message;

      return {
        content: mapResponseContent(response.content),
        finishReason: mapFinishReason(response.stop_reason),
        usage: mapUsage(response.usage),
        warnings: [],
        request: {
          body: request,
        },
        response: {
          id: response.id,
          modelId: response.model,
        },
      };
    },
    async doStream(options) {
      const request = buildRequest(modelId, options, true);

      const responseStream = await anthropic.messages.create(request, {
        signal: options.abortSignal,
        headers: stripUndefinedHeaders(options.headers),
      });

      type ToolCallState = {
        id: string;
        toolName: string;
        initialInput: unknown;
        streamedInput: string;
        sawInputDelta: boolean;
      };

      const stream = new ReadableStream<LanguageModelV3StreamPart>({
        async start(controller) {
          const textBlocks = new Map<number, string>();
          const reasoningBlocks = new Map<number, string>();
          const toolCalls = new Map<number, ToolCallState>();

          let usage = emptyUsage();
          let finishReason: LanguageModelV3FinishReason = {
            unified: "stop",
            raw: undefined,
          };

          let didSendTerminalPart = false;
          let sawMessageStop = false;

          const sendFinishAndClose = () => {
            if (didSendTerminalPart) {
              return;
            }

            controller.enqueue({
              type: "finish",
              usage,
              finishReason,
            });
            controller.close();
            didSendTerminalPart = true;
          };

          const sendErrorAndClose = (error: unknown) => {
            if (didSendTerminalPart) {
              return;
            }

            controller.enqueue({ type: "error", error });
            controller.close();
            didSendTerminalPart = true;
          };

          controller.enqueue({ type: "stream-start", warnings: [] });

          try {
            streamLoop: for await (const event of responseStream as AsyncIterable<RawMessageStreamEvent>) {
              if (options.includeRawChunks) {
                controller.enqueue({ type: "raw", rawValue: event });
              }

              switch (event.type) {
                case "message_start": {
                  usage = mapUsage(event.message.usage);

                  controller.enqueue({
                    type: "response-metadata",
                    id: event.message.id,
                    modelId: event.message.model,
                  });
                  break;
                }

                case "message_delta": {
                  usage = mapUsage(event.usage);
                  finishReason = mapFinishReason(event.delta.stop_reason);
                  break;
                }

                case "content_block_start": {
                  const block = event.content_block;

                  if (block.type === "text") {
                    const id = `text-${event.index}`;
                    textBlocks.set(event.index, id);
                    controller.enqueue({ type: "text-start", id });

                    if (block.text) {
                      controller.enqueue({
                        type: "text-delta",
                        id,
                        delta: block.text,
                      });
                    }

                    break;
                  }

                  if (block.type === "thinking") {
                    const id = `reasoning-${event.index}`;
                    reasoningBlocks.set(event.index, id);
                    controller.enqueue({ type: "reasoning-start", id });

                    if (block.thinking) {
                      controller.enqueue({
                        type: "reasoning-delta",
                        id,
                        delta: block.thinking,
                      });
                    }

                    break;
                  }

                  if (block.type === "tool_use") {
                    const toolCallState: ToolCallState = {
                      id: block.id,
                      toolName: block.name,
                      initialInput: block.input,
                      streamedInput: "",
                      sawInputDelta: false,
                    };

                    toolCalls.set(event.index, toolCallState);
                    controller.enqueue({
                      type: "tool-input-start",
                      id: toolCallState.id,
                      toolName: toolCallState.toolName,
                    });
                  }

                  break;
                }

                case "content_block_delta": {
                  const textId = textBlocks.get(event.index);
                  const reasoningId = reasoningBlocks.get(event.index);
                  const toolCallState = toolCalls.get(event.index);

                  if (event.delta.type === "text_delta" && textId) {
                    controller.enqueue({
                      type: "text-delta",
                      id: textId,
                      delta: event.delta.text,
                    });
                    break;
                  }

                  if (event.delta.type === "thinking_delta" && reasoningId) {
                    controller.enqueue({
                      type: "reasoning-delta",
                      id: reasoningId,
                      delta: event.delta.thinking,
                    });
                    break;
                  }

                  if (
                    event.delta.type === "input_json_delta" &&
                    toolCallState
                  ) {
                    toolCallState.sawInputDelta = true;
                    toolCallState.streamedInput += event.delta.partial_json;

                    controller.enqueue({
                      type: "tool-input-delta",
                      id: toolCallState.id,
                      delta: event.delta.partial_json,
                    });
                  }

                  break;
                }

                case "content_block_stop": {
                  const textId = textBlocks.get(event.index);
                  const reasoningId = reasoningBlocks.get(event.index);
                  const toolCallState = toolCalls.get(event.index);

                  if (textId) {
                    controller.enqueue({ type: "text-end", id: textId });
                    textBlocks.delete(event.index);
                    break;
                  }

                  if (reasoningId) {
                    controller.enqueue({
                      type: "reasoning-end",
                      id: reasoningId,
                    });
                    reasoningBlocks.delete(event.index);
                    break;
                  }

                  if (toolCallState) {
                    controller.enqueue({
                      type: "tool-input-end",
                      id: toolCallState.id,
                    });

                    const rawInput = toolCallState.sawInputDelta
                      ? toolCallState.streamedInput
                      : JSON.stringify(toolCallState.initialInput ?? {});

                    let normalizedInput = rawInput.trim();

                    if (normalizedInput.length === 0) {
                      normalizedInput = JSON.stringify(
                        toolCallState.initialInput ?? {}
                      );
                    }

                    if (normalizedInput.length === 0) {
                      normalizedInput = "{}";
                    }

                    controller.enqueue({
                      type: "tool-call",
                      toolCallId: toolCallState.id,
                      toolName: toolCallState.toolName,
                      input: normalizedInput,
                    });

                    toolCalls.delete(event.index);
                  }

                  break;
                }

                case "message_stop": {
                  sawMessageStop = true;
                  break streamLoop;
                }

                default:
                  break;
              }
            }

            sendFinishAndClose();
          } catch (error) {
            // Some Anthropic-compatible endpoints can throw during stream teardown
            // after a valid `message_stop` has already been received.
            if (sawMessageStop) {
              sendFinishAndClose();
              return;
            }

            sendErrorAndClose(error);
          }
        },
      });

      return {
        stream,
        request: {
          body: request,
        },
      };
    },
  };
}

export const myProvider = isTestEnvironment
  ? (() => {
      const { chatModel, titleModel } = require("./models.mock");
      return customProvider({
        languageModels: {
          "chat-model": chatModel,
          "title-model": titleModel,
        },
      });
    })()
  : null;

export function getLanguageModel(modelId: string) {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel(modelId);
  }

  const normalizedModelId = normalizeModelId(modelId);
  return createLanguageModel(normalizedModelId);
}

export function getTitleModel() {
  if (isTestEnvironment && myProvider) {
    return myProvider.languageModel("title-model");
  }
  const normalizedModelId = normalizeModelId(titleModel.id);
  return createLanguageModel(normalizedModelId);
}
