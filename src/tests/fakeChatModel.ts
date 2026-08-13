import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseChatModelParams } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";

/**
 * A single tool call to script into a fake AI response.
 *
 * @typedef {Object} ScriptedToolCall
 * @property {string} name - Name of the tool the model should call.
 * @property {Object.<string, *>} args - Arguments passed to the tool.
 * @property {string} [id] - Optional call id; defaults to `call_<index>`.
 */
export interface ScriptedToolCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}

/**
 * Builds an {@link AIMessage} that requests one or more tool calls, as the agent
 * emits mid-loop before it has a final answer.
 *
 * @param {ScriptedToolCall[]} calls - Tool calls to attach, in order.
 * @returns {AIMessage} A message with empty content and populated `tool_calls`.
 * @example
 * // Model asks to call getApi, then (next turn) answers in text.
 * const model = new FakeChatModel({
 *   responses: [
 *     toolCallMessage([{ name: "getApi", args: { name: "payments-api" } }]),
 *     textMessage("payments-api is in production."),
 *   ],
 * });
 */
export function toolCallMessage(calls: ScriptedToolCall[]): AIMessage {
  return new AIMessage({
    content: "",
    tool_calls: calls.map((c, i) => ({
      id: c.id ?? `call_${i}`,
      name: c.name,
      args: c.args,
      type: "tool_call",
    })),
  });
}

/**
 * Builds a plain-text {@link AIMessage}, as the agent emits for a final answer.
 *
 * @param {string} content - The message text.
 * @returns {AIMessage} A message carrying `content` and no tool calls.
 */
export function textMessage(content: string): AIMessage {
  return new AIMessage({ content });
}

/**
 * Constructor fields for {@link FakeChatModel}.
 *
 * @typedef {Object} FakeChatModelParams
 * @property {AIMessage[]} responses - Scripted responses returned in order, one
 *   per model invocation.
 */
export interface FakeChatModelParams extends BaseChatModelParams {
  responses: AIMessage[];
}

/**
 * Deterministic chat model for unit tests.
 *
 * @class
 * @classdesc Returns the scripted `responses` in order, verbatim (content +
 * tool_calls), and never touches the network or needs an API key (AGENTS.md §2:
 * mock the model; §3: unit tests must not hit OpenAI). {@link FakeChatModel#bindTools}
 * is a no-op that preserves the script so agent wiring can bind the tool belt and
 * tests can assert tool selection, not prose.
 *
 * @param {FakeChatModelParams} params - Scripted responses plus base chat-model options.
 */
export class FakeChatModel extends BaseChatModel {
  private readonly responses: AIMessage[];
  private index = 0;
  /**
   * Messages seen on each invocation, in call order. Lets tests assert what was
   * sent to the model (grounding), not just what came back.
   *
   * @type {BaseMessage[][]}
   */
  readonly calls: BaseMessage[][] = [];

  constructor(params: FakeChatModelParams) {
    const { responses, ...rest } = params;
    super(rest);
    this.responses = responses;
  }

  /**
   * @returns {string} The LangChain model-type identifier.
   */
  _llmType(): string {
    return "fake-chat-model";
  }

  /**
   * No-op tool binding: records nothing and returns the same model so the script
   * is preserved. Present so agent code can call `.bindTools(tools)` unchanged.
   *
   * @param {unknown} [_tools] - Tool belt (ignored).
   * @param {unknown} [_kwargs] - Call options (ignored).
   * @returns {this} This model, unchanged.
   */
  override bindTools(_tools?: unknown, _kwargs?: unknown): this {
    return this;
  }

  /**
   * Returns the next scripted response and advances the cursor, recording the
   * inbound messages on {@link FakeChatModel#calls}.
   *
   * @param {BaseMessage[]} messages - Conversation sent to the model this turn.
   * @returns {Promise<ChatResult>} A result wrapping the next scripted message.
   * @throws {Error} If the script is exhausted (more invocations than responses).
   */
  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    this.calls.push(messages);
    const message = this.responses[this.index];
    this.index += 1;
    if (!message) {
      throw new Error(
        `FakeChatModel: no scripted response for invocation #${this.index} ` +
          `(only ${this.responses.length} provided)`
      );
    }
    const text = typeof message.content === "string" ? message.content : "";
    return { generations: [{ text, message }] };
  }
}