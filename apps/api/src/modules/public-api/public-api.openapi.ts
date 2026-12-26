/** The reference for version 1. Served at /api/public/v1/openapi.json. Change it with the routes. */
const ref = { name: 'ref', in: 'path', required: true, schema: { type: 'string' }, description: 'Issue id or key, e.g. WEB-12' };
const paging = [
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
  { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'nextCursor of the page before' },
];
const filters = [
  'projectId', 'q', 'statusId', 'category', 'typeId', 'priority', 'assignee', 'reporter',
  'labelId', 'state', 'overdue', 'topLevel', 'parentId', 'epicId', 'cf',
].map((name) => ({ name, in: 'query', schema: { type: 'string' } }));

const op = (summary: string, scope: string, parameters: object[] = [], body?: object) => ({
  summary,
  description: `Scope: ${scope}`,
  parameters,
  ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
  responses: {
    '2XX': { description: '{ "success": true, "data": ... }' },
    '4XX': { description: '{ "success": false, "code": "...", "message": "...", "errors"?: {} }' },
  },
});
const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required });
const text = { type: 'string' };

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Workhuddle API',
    version: '1.0.0',
    description: 'Send Authorization: Bearer wh_live_... Limit: 600 requests per key per hour.',
  },
  servers: [{ url: '/api/public/v1' }],
  security: [{ apiKey: [] }],
  components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/meta': { get: op('Issue types, statuses and labels', 'issues:read') },
    '/projects': { get: op('List projects', 'projects:read', paging) },
    '/projects/{id}': { get: op('Get a project', 'projects:read', [{ name: 'id', in: 'path', required: true, schema: text }]) },
    '/members': { get: op('List members (name and role)', 'members:read', paging) },
    '/issues': {
      get: op('List issues, oldest first', 'issues:read', [...filters, ...paging]),
      post: op('Create an issue', 'issues:write', [], object({ projectId: text, title: text, description: text, priority: text }, ['title'])),
    },
    '/issues/{ref}': {
      get: op('Get an issue', 'issues:read', [ref]),
      patch: op('Update issue fields', 'issues:write', [ref], object({ title: text, description: text, priority: text, dueDate: text })),
    },
    '/issues/{ref}/transition': {
      post: op('Change status', 'issues:write', [ref], object({ statusId: text, reason: text }, ['statusId'])),
    },
    '/issues/{ref}/comments': {
      post: op('Add a comment', 'comments:write', [ref], object({ text, parentId: text }, ['text'])),
    },
  },
};
