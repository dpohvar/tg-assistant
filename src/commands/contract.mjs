import { syntaxError } from "./arguments.mjs";
export const sections = [
  "usage",
  "vault", "ws", "mcp", "widget",
  "agent",
  "task",
  "chat",
  "user",
  "owner",
  "rules",
  "triggers",
  "git",
  "file",
  "temp",
  "bot",
];
export function parseTarget(parts, { star = false } = {}) {
  if (!parts.length) return { kind: "current" };
  if (star && parts.length === 1 && parts[0] === "*") return { kind: "all" };
  if (parts.length === 1) return { kind: "agent", id: parts[0] };
  if (
    parts.length === 2 &&
    parts[0] === "in" &&
    /^-?\d+$/.test(parts[1]) &&
    Number.isSafeInteger(Number(parts[1])) &&
    Number(parts[1]) !== 0
  )
    return { kind: "chat", id: Number(parts[1]) };
  throw syntaxError("Invalid target.");
}
export function pagination(parts) {
  let range;
  if (/^\d+(?:-\d+)?$/.test(parts[0] ?? "")) range = parts.shift();
  return range;
}
export function commandError(section, message) {
  return `${message}\n/help${sections.includes(section) ? " " + section : ""}`;
}
export function range(value) {
  if (!value) return [0, 10];
  const m = /^(\d+)(?:-(\d+))?$/.exec(value);
  if (
    !m ||
    Number(m[1]) < 1 ||
    Number(m[2] ?? m[1]) < Number(m[1]) ||
    !Number.isSafeInteger(Number(m[2] ?? m[1]))
  )
    throw new Error("Specify a position N or a range FROM-TO.");
  return [Number(m[1]) - 1, Number(m[2] ?? m[1])];
}
