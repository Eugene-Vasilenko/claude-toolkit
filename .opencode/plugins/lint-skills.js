import { execFile } from "node:child_process"
import { promisify } from "node:util"
import path from "node:path"

const execFileAsync = promisify(execFile)

function extractPaths(tool, input) {
  if (!input || typeof input !== "object") return []
  if (tool === "edit" || tool === "write") {
    const p = input.path ?? input.filePath
    return typeof p === "string" && p ? [p] : []
  }
  if (tool === "patch" && typeof input.patchText === "string") {
    const paths = []
    for (const m of input.patchText.matchAll(/^\*\*\* (?:Add|Update) File: (.+)$/gm)) {
      paths.push(m[1].trim())
    }
    return paths
  }
  return []
}

function appendMessage(result, message) {
  if (!result || typeof result !== "object") return result
  if (typeof result.content === "string") {
    return { ...result, content: `${result.content}\n\n${message}` }
  }
  if (Array.isArray(result.content)) {
    return { ...result, content: [...result.content, { type: "text", text: message }] }
  }
  if (typeof result.output === "string") {
    return { ...result, output: `${result.output}\n\n${message}` }
  }
  return result
}

export default {
  id: "lint-skills",
  async setup(ctx) {
    const root = ctx.location?.directory || process.cwd()
    const script = path.join(root, "scripts", "lint-skills.py")

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.status !== "completed") return
      if (event.tool !== "edit" && event.tool !== "write" && event.tool !== "patch") return

      const pluginsDir = path.join(root, "plugins") + path.sep
      const resolved = extractPaths(event.tool, event.input)
        .map((p) => (path.isAbsolute(p) ? p : path.resolve(root, p)))
        .filter((p) => p.startsWith(pluginsDir))
      if (resolved.length === 0) return

      try {
        await execFileAsync("python3", [script, ...resolved], { cwd: root, timeout: 10_000 })
      } catch (err) {
        const stderr = (err && typeof err.stderr === "string" ? err.stderr : "").trim()
        if (stderr) {
          event.result = appendMessage(event.result, `lint-skills.py errors:\n${stderr}`)
        }
      }
    })
  },
}
