import { describe, expect, it } from "vitest";
import {
  AgentExecutor,
  alpacaMCPTools,
  executeTool,
  safeAlpacaTools,
  toolsToOpenAIFunctions,
  tradingTools,
} from "investing-trading-agents";

describe("investing-trading-agents public tool exports", () => {
  it("re-exports the LangChain trading tools used by chat routes", () => {
    expect(AgentExecutor).toBeTypeOf("function");
    expect(Array.isArray(tradingTools)).toBe(true);
    expect(tradingTools.length).toBeGreaterThan(0);
    expect(toolsToOpenAIFunctions).toBeTypeOf("function");
    expect(executeTool).toBeTypeOf("function");
  });

  it("re-exports the Alpaca MCP tool lists used by strategy chat", () => {
    expect(Array.isArray(alpacaMCPTools)).toBe(true);
    expect(alpacaMCPTools.length).toBeGreaterThan(0);
    expect(Array.isArray(safeAlpacaTools)).toBe(true);
    expect(safeAlpacaTools.length).toBeGreaterThan(0);
  });
});
