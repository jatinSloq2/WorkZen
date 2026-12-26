'use client';

import { useQuery } from '@tanstack/react-query';
import { PageContainer, PageHeader } from '@/components/layout/page';
import { LoadingState } from '@/components/layout/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { endpointsOf, type OpenApiFile } from './reference';
import { useApiBase } from './use-api-base';

const SPEC = '/api/public/v1/openapi.json';

/** Not `api()`: the file is plain OpenAPI, without the { success, data } envelope. */
async function loadSpec(): Promise<OpenApiFile> {
  const res = await fetch(SPEC);
  if (!res.ok) throw new Error('The reference could not be loaded.');
  return (await res.json()) as OpenApiFile;
}

export function ReferenceScreen() {
  const spec = useQuery({ queryKey: ['api-reference'], queryFn: loadSpec });
  const base = useApiBase();

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="API reference"
        description={spec.data?.info.description}
        actions={
          <Button variant="secondary" asChild>
            <a href={SPEC} target="_blank" rel="noreferrer">
              Open the OpenAPI file
            </a>
          </Button>
        }
      />
      {spec.isPending && <LoadingState />}
      {spec.isError && (
        <Alert variant="error">
          <p>{spec.error.message}</p>
          <Button variant="secondary" onClick={() => spec.refetch()}>
            Try again
          </Button>
        </Alert>
      )}
      {spec.data && (
        <>
          <p className="text-[13px] text-muted-foreground">
            Version {spec.data.info.version}. Every path below follows{' '}
            <code className="break-all font-mono text-foreground">{base}</code>
          </p>
          {endpointsOf(spec.data).map((e) => (
            <Card key={e.id}>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">{e.method}</Badge>
                  <h2 className="break-all font-mono text-sm font-semibold">{e.path}</h2>
                </div>
                <p className="text-[13px]">
                  {e.summary}
                  {e.scope && <span className="text-muted-foreground">. Scope: {e.scope}</span>}
                </p>
                {e.fields.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="py-1 pr-4 font-semibold">Field</th>
                          <th className="py-1 pr-4 font-semibold">In</th>
                          <th className="py-1 pr-4 font-semibold">Type</th>
                          <th className="py-1 font-semibold">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider">
                        {e.fields.map((f) => (
                          <tr key={`${f.where}-${f.name}`}>
                            <td className="py-1 pr-4 font-mono">{f.name}</td>
                            <td className="py-1 pr-4">{f.where}</td>
                            <td className="py-1 pr-4">{f.type}</td>
                            <td className="py-1">
                              {[f.required ? 'Required' : '', f.description ?? '']
                                .filter(Boolean)
                                .join('. ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </PageContainer>
  );
}
