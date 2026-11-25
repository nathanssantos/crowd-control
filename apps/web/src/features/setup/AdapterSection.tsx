import { ADAPTER_SCHEMA_FILE, ADAPTER_SCHEMA_SKILL } from '@crowd-control/protocol';
import { Banner, Button, SkeletonRows, WarningIcon } from '@crowd-control/ui';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { adapterPath, adapterQueryKey } from '../adapter/adapterQuery.ts';

const words = messages.adapter;

export function AdapterSection({ projectId }: { projectId: string }) {
  const client = useApiClient();
  const headingId = useId();
  const adapter = useQuery({
    queryKey: adapterQueryKey(projectId),
    queryFn: () => client.adapter(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const { data } = adapter;
  return (
    <section data-tour="setup-adapter" aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {words.section}
      </h2>
      {data === undefined ? (
        adapter.isError ? (
          <FailureNotice
            summary={words.sectionFailed}
            error={adapter.error}
            onRetry={() => {
              void adapter.refetch();
            }}
          />
        ) : (
          <SkeletonRows label={words.sectionLoading} rows={2} />
        )
      ) : (
        <>
          <p className="text-dense text-pretty text-ink-muted">
            {data.version === null ? words.fileMissing(data.file) : words.fileExists(data.file)}
          </p>
          {data.problems.map((problem) => (
            <Banner key={problem.code} tone="danger" icon={<WarningIcon active />}>
              {problem.code === 'file_not_readable' ? words.fileProblem : words.schemaProblem}
            </Banner>
          ))}
          {data.schema === null ? (
            <p className="text-dense text-pretty text-ink-muted">
              {words.noSchema(`${ADAPTER_SCHEMA_SKILL}/${ADAPTER_SCHEMA_FILE}`)}
            </p>
          ) : (
            <Button asChild className="self-start">
              <Link to={adapterPath(projectId)}>
                {data.version === null ? words.create : words.edit}
              </Link>
            </Button>
          )}
        </>
      )}
    </section>
  );
}
