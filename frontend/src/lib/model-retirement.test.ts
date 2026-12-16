import { describe, expect, it } from "vitest"
import { type CatalogueModel, findCatalogueReplacement } from "./model-retirement"

const retirement = (replacement: string) => ({ date: "2026-10-23", replacement, source: "", shut_down: true })
const model = (model_id: string, extra: Partial<CatalogueModel> = {}): CatalogueModel => ({
  model_id, is_active: true, base_url: null, retirement: null, ...extra,
})
const find = (replacement: string, ...catalogue: CatalogueModel[]) =>
  findCatalogueReplacement("openai:gpt-4", retirement(replacement), catalogue)

describe("findCatalogueReplacement", () => {
  it("prefers the provider's suggestion when the catalogue has it", () => {
    expect(find("gpt-5.6-sol", model("openai:gpt-6.2-sol"), model("openai/gpt-5.6-sol"))).toBe("openai/gpt-5.6-sol")
  })

  it("else picks the newest model of the same line", () => {
    const catalogue = ["openai:gpt-6-luna", "openai:gpt-6-sol", "openai:gpt-6.2-sol", "openai:gpt-6.1-sol"]
    expect(find("gpt-5.6-sol", ...catalogue.map((id) => model(id)))).toBe("openai:gpt-6.2-sol")
  })

  it("knows Anthropic's lines", () => {
    const catalogue = [model("anthropic:claude-sonnet-5-5"), model("anthropic:claude-opus-5-5")]
    expect(
      findCatalogueReplacement("anthropic:claude-opus-4-1", retirement("claude-opus-4-8"), catalogue),
    ).toBe("anthropic:claude-opus-5-5")
  })

  it.each([
    ["another line", model("openai:gpt-6-luna")],
    ["another provider", model("openrouter:gpt-6.2-sol")],
    ["an inactive model", model("openai:gpt-6.2-sol", { is_active: false })],
    ["a custom server", model("openai:gpt-6.2-sol", { base_url: "https://llm.example.com" })],
    ["a model with its own shutdown date", model("openai:gpt-5.6-sol", { retirement: retirement("gpt-6.2-sol") })],
  ])("does not suggest %s", (_, candidate) => {
    expect(find("gpt-5.6-sol", candidate)).toBeUndefined()
  })
})
