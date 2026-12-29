#!/usr/bin/env tsx
/**
 * ngPAY Orbit MCP server over stdio (Stellar Testnet prototype).
 * Run: npm run mcp
 * stdout is the JSON-RPC channel — all logging goes to stderr.
 * See docs/x402-mcp.md for Claude/Cursor configuration.
 */
import { createInterface } from "node:readline";
import { handleMcpJsonRpc } from "../src/lib/mcp-tools";

console.error("ngPAY Orbit MCP server (Stellar Testnet prototype) running on stdio");

const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg: unknown;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"
    );
    return;
  }
  const messages = Array.isArray(msg) ? msg : [msg];
  for (const m of messages) {
    const reply = await handleMcpJsonRpc(m as Record<string, unknown>);
    if (reply) process.stdout.write(JSON.stringify(reply) + "\n");
  }
});
