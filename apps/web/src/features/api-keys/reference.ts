/** Turns the OpenAPI file into the rows the reference page shows. */

type Schema = { type?: string };
type Operation = {
  summary?: string;
  description?: string;
  parameters?: { name: string; in: string; description?: string; schema?: Schema }[];
  requestBody?: {
    content?: Record<
      string,
      { schema?: { properties?: Record<string, Schema>; required?: string[] } }
    >;
  };
};

export type OpenApiFile = {
  info: { title: string; version: string; description?: string };
  servers?: { url: string }[];
  paths: Record<string, Record<string, Operation>>;
};

export type Field = {
  name: string;
  where: 'path' | 'query' | 'body';
  type: string;
  required: boolean;
  description?: string;
};

export type Endpoint = {
  id: string;
  method: string;
  path: string;
  summary: string;
  scope: string | null;
  fields: Field[];
};

export function endpointsOf(file: OpenApiFile): Endpoint[] {
  return Object.entries(file.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => {
      const body = op.requestBody?.content?.['application/json']?.schema;
      const parameters: Field[] = (op.parameters ?? []).map((p) => ({
        name: p.name,
        where: p.in === 'path' ? 'path' : 'query',
        type: p.schema?.type ?? 'string',
        required: p.in === 'path',
        description: p.description,
      }));
      const fields: Field[] = Object.entries(body?.properties ?? {}).map(([name, schema]) => ({
        name,
        where: 'body',
        type: schema.type ?? 'string',
        required: body?.required?.includes(name) ?? false,
      }));
      return {
        id: `${method} ${path}`,
        method: method.toUpperCase(),
        path,
        summary: op.summary ?? '',
        scope: /^Scope: (\S+)/.exec(op.description ?? '')?.[1] ?? null,
        fields: [...parameters, ...fields],
      };
    }),
  );
}
