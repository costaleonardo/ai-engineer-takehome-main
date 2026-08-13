import { describe, it, expect } from "vitest";
import { HumanMessage } from "@langchain/core/messages";
import { FakeChatModel, toolCallMessage, textMessage } from "./fakeChatModel.js";

describe("FakeChatModel", () => {
  it("returns scripted responses in order (tool call, then final text)", async () => {
    const model = new FakeChatModel({
      responses: [
        toolCallMessage([{ name: "getApi", args: { name: "payments-api" } }]),
        textMessage("payments-api is in production."),
      ],
    });

    const first = await model.invoke([new HumanMessage("tell me about payments-api")]);
    expect(first.tool_calls).toEqual([
      { id: "call_0", name: "getApi", args: { name: "payments-api" }, type: "tool_call" },
    ]);

    const second = await model.invoke([new HumanMessage("continue")]);
    expect(second.tool_calls ?? []).toEqual([]);
    expect(second.content).toBe("payments-api is in production.");
  });

  it("records the messages it was invoked with, so tests can assert grounding", async () => {
    const model = new FakeChatModel({ responses: [textMessage("ok")] });
    await model.invoke([new HumanMessage("hi")]);
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]?.[0]?.content).toBe("hi");
  });

  it("bindTools yields a model that still follows the script (agent wiring)", async () => {
    const model = new FakeChatModel({ responses: [textMessage("done")] });
    const bound = model.bindTools([]);
    const res = await bound.invoke([new HumanMessage("go")]);
    expect(res.content).toBe("done");
  });

  it("throws a clear error when the script runs out of responses", async () => {
    const model = new FakeChatModel({ responses: [textMessage("only one")] });
    await model.invoke([new HumanMessage("first")]);
    await expect(model.invoke([new HumanMessage("second")])).rejects.toThrow(
      /no scripted response/i
    );
  });
});
