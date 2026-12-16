type Schema = Record<string, unknown>;

function nullable(prop: Schema): Schema {
  const out: Schema = { ...prop };
  if (typeof out.type === "string" && out.type !== "null") out.type = [out.type, "null"];
  else if (Array.isArray(out.type) && !out.type.includes("null")) out.type = [...out.type, "null"];
  if (Array.isArray(out.enum) && !out.enum.includes(null)) out.enum = [...out.enum, null];
  return out;
}

export function allowNullOptional(schema: Schema): Schema {
  const out: Schema = { ...schema };
  if (out.items && typeof out.items === "object") out.items = allowNullOptional(out.items as Schema);
  if (out.properties && typeof out.properties === "object") {
    const required = new Set(Array.isArray(out.required) ? (out.required as string[]) : []);
    out.properties = Object.fromEntries(
      Object.entries(out.properties as Record<string, Schema>).map(([key, prop]) => {
        const inner = allowNullOptional(prop);
        return [key, required.has(key) ? inner : nullable(inner)];
      })
    );
  }
  return out;
}

export function dropNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.map(dropNulls) as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, dropNulls(v)])
    ) as T;
  }
  return value;
}
