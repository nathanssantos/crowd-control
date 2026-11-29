import {
  ADAPTER_SCHEMA_FILE,
  ADAPTER_SCHEMA_SKILL,
  type AdapterResponse,
} from '@crowd-control/protocol';
import { Banner, Button, SkeletonRows, WarningIcon } from '@crowd-control/ui';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { adapterPath, adapterQueryKey } from '../adapter/adapterQuery.ts';

const words = messages.adapter;

function AdapterSummary({ projectId, data }: { projectId: string; data: AdapterResponse }) {
  return (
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
  );
}

interface AdapterSectionBodyProps {
  projectId: string;
  adapter: UseQueryResult<AdapterResponse, unknown>;
}

function AdapterSectionBody({ projectId, adapter }: AdapterSectionBodyProps) {
  if (adapter.data !== undefined)
    return <AdapterSummary projectId={projectId} data={adapter.data} />;
  if (!adapter.isError) return <SkeletonRows label={words.sectionLoading} rows={2} />;
  return (
    <FailureNotice
      summary={words.sectionFailed}
      error={adapter.error}
      onRetry={() => {
        void adapter.refetch();
      }}
    />
  );
}

export function AdapterSection({ projectId }: { projectId: string }) {
  const client = useApiClient();
  const headingId = useId();
  const adapter = useQuery({
    queryKey: adapterQueryKey(projectId),
    queryFn: () => client.adapter(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-dense font-semibold tracking-title">
        {words.section}
      </h2>
      <AdapterSectionBody projectId={projectId} adapter={adapter} />
    </section>
  );
}
