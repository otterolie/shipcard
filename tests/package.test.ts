import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { llmsTxtProblems } from "../src/index.js";

const read = (file: string) => fs.readFileSync(file, "utf8");

describe("files shipped for AI tools", () => {
  it("publishes llms.txt, the agent skill and the docs", () => {
    const pkg = JSON.parse(read("package.json")) as { files: string[] };
    expect(pkg.files).toEqual(expect.arrayContaining(["llms.txt", "skills", "docs"]));
  });

  it("has an llms.txt that passes shipcard's own llms.txt check", () => {
    expect(llmsTxtProblems(read("llms.txt"))).toEqual([]);
  });

  it("has a skill with a name and a description", () => {
    const skill = read("skills/shipcard/SKILL.md");
    expect(skill).toMatch(/^---\nname: shipcard\ndescription: .{80,}\n---\n/);
  });
});
