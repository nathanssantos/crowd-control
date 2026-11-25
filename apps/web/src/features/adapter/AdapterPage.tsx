import {
  ADAPTER_SCHEMA_FILE,
  ADAPTER_SCHEMA_SKILL,
  type AdapterResponse,
  type AdapterValues,
  type SchemaNode,
} from '@crowd-control/protocol';
import {
  Banner,
  Button,
  cx,
  Dialog,
  DoneIcon,
  FOCUS_RING,
  ScrollArea,
  SkeletonRows,
  TextLink,
  WarningIcon,
} from '@crowd-control/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/errors.ts';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { UnknownProject } from '../projects/UnknownProject.tsx';
import { useRouteProject } from '../projects/useRouteProject.ts';
import { setupPath } from '../setup/setupPath.ts';
import { adapterQueryKey } from './adapterQuery.ts';
import { SchemaField } from './SchemaField.tsx';
import { describedValues, labelOfPath, stepsOf } from './schemaFields.ts';

const words = messages.adapter;
const CONFLICT = 409;
const REVIEW = 'review';

interface ReviewProps {
  projectId: string;
  schema: SchemaNode;
  file: string;
  values: AdapterValues;
  version: string | null;
  onWritten: (version: string) => void;
  onReadAgain: () => void;
  onPrevious: (() => void) | null;
}

function Review({
  projectId,
  schema,
  file,
  values,
  version,
  onWritten,
  onReadAgain,
  onPrevious,
}: ReviewProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const headingId = useId();
  const [confirming, setConfirming] = useState(false);
  const writeInFlight = useRef(false);
  const preview = useQuery({
    queryKey: ['adapter-preview', projectId, JSON.stringify(values)],
    queryFn: () => client.previewAdapter(projectId, values),
    retry: false,
  });
  const writing = useMutation({
    mutationFn: () => client.writeAdapter(projectId, { values, version }),
    onSuccess: (written) => {
      onWritten(written.version);
      void queryClient.invalidateQueries({ queryKey: adapterQueryKey(projectId) });
    },
    onSettled: () => {
      writeInFlight.current = false;
      setConfirming(false);
    },
  });
  const changedOnDisk = writing.error instanceof ApiError && writing.error.status === CONFLICT;
  const invalid = preview.data?.invalid ?? [];

  const previous =
    onPrevious === null ? null : <Button onClick={onPrevious}>{words.previous}</Button>;

  if (preview.isPending || preview.isError) {
    return (
      <div className="flex flex-col gap-3">
        {preview.isPending ? (
          <SkeletonRows label={words.previewLoading} rows={4} />
        ) : (
          <FailureNotice summary={words.previewFailed} error={preview.error} />
        )}
        <div className="flex flex-wrap gap-2">{previous}</div>
      </div>
    );
  }
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold tracking-title">
        {words.previewTitle}
      </h2>
      <ScrollArea
        label={words.previewTitle}
        className="rounded-md border border-line bg-canvas"
        viewportClassName="max-h-96"
      >
        <pre className="p-3 font-mono text-dense whitespace-pre-wrap">{preview.data.text}</pre>
      </ScrollArea>
      {preview.data.keptKeys.length === 0 ? null : (
        <p className="text-xs text-ink-muted">{words.kept(preview.data.keptKeys.join(', '))}</p>
      )}
      {invalid.length === 0 ? null : (
        <Banner tone="danger" icon={<WarningIcon active />}>
          <p className="font-medium">{words.invalidTitle}</p>
          <ul className="text-xs">
            {invalid.map((field) => (
              <li key={field.path}>
                {labelOfPath(schema, field.path)} {words.invalidKinds[field.code]}
              </li>
            ))}
          </ul>
        </Banner>
      )}
      {writing.isSuccess ? (
        <Banner tone="success" role="status" icon={<DoneIcon />}>
          {words.written(file)}
        </Banner>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {previous}
        {writing.isSuccess ? null : (
          <Button
            variant="primary"
            disabled={invalid.length > 0}
            onClick={() => {
              setConfirming(true);
            }}
          >
            {words.write}
          </Button>
        )}
      </div>
      {changedOnDisk ? (
        <Banner
          tone="danger"
          role="alert"
          icon={<WarningIcon active />}
          action={
            <Button size="sm" onClick={onReadAgain}>
              {words.readAgain}
            </Button>
          }
        >
          {words.changedOnDisk}
        </Banner>
      ) : writing.isError ? (
        <FailureNotice summary={words.writeFailed} error={writing.error} />
      ) : null}
      {confirming ? (
        <Dialog
          open
          onOpenChange={setConfirming}
          title={words.confirmTitle}
          description={words.confirmText(file)}
          closeLabel={messages.close}
          size="sm"
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirming(false);
                }}
              >
                {words.cancel}
              </Button>
              <Button
                variant="primary"
                disabled={writing.isPending}
                onClick={() => {
                  if (writeInFlight.current) return;
                  writeInFlight.current = true;
                  writing.mutate();
                }}
              >
                {writing.isPending ? words.writing : words.confirm}
              </Button>
            </>
          }
        >
          {null}
        </Dialog>
      ) : null}
    </section>
  );
}

interface WizardProps {
  projectId: string;
  adapter: AdapterResponse & { schema: SchemaNode };
  onReadAgain: () => void;
}

function Wizard({ projectId, adapter, onReadAgain }: WizardProps) {
  const { schema } = adapter;
  const [version, setVersion] = useState(adapter.version);
  const steps = stepsOf(schema, words.general);
  const [values, setValues] = useState<AdapterValues>(() =>
    describedValues(schema, adapter.current),
  );
  const [stepId, setStepId] = useState(steps[0]?.id ?? REVIEW);
  const position = steps.findIndex((step) => step.id === stepId);
  const step = steps[position];
  const required = schema.required ?? [];
  const order = [...steps.map((each) => each.id), REVIEW];
  const go = (offset: number) => {
    const next = order[order.indexOf(stepId) + offset];
    if (next !== undefined) setStepId(next);
  };

  return (
    <div className="flex flex-col gap-5 md:flex-row md:items-start">
      <nav aria-label={words.steps} className="md:w-56 md:shrink-0">
        <ol className="flex flex-wrap gap-1 md:flex-col">
          {[...steps, { id: REVIEW, title: words.review }].map((each, index) => (
            <li key={each.id}>
              <button
                type="button"
                aria-current={each.id === stepId ? 'step' : undefined}
                onClick={() => {
                  setStepId(each.id);
                }}
                className={cx(
                  'flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm',
                  'transition-colors duration-150 hover:bg-raised max-shell:min-h-11',
                  each.id === stepId && 'bg-accent-soft font-medium text-accent-ink',
                  FOCUS_RING,
                )}
              >
                <span className="tabular-nums text-ink-muted">{index + 1}.</span>
                {each.title}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {step === undefined ? (
          <Review
            projectId={projectId}
            schema={schema}
            file={adapter.file}
            values={values}
            version={version}
            onWritten={setVersion}
            onReadAgain={onReadAgain}
            onPrevious={
              steps.length === 0
                ? null
                : () => {
                    go(-1);
                  }
            }
          />
        ) : (
          <section aria-label={step.title} className="flex flex-col gap-4">
            <h2 className="text-base font-semibold tracking-title">{step.title}</h2>
            {step.description === null ? null : (
              <p className="text-dense text-ink-muted">{step.description}</p>
            )}
            {step.keys.map((key) => {
              const node = schema.properties?.[key];
              return node === undefined ? null : (
                <SchemaField
                  key={key}
                  name={key}
                  node={node}
                  value={values[key]}
                  required={required.includes(key)}
                  onChange={(next) => {
                    setValues({ ...values, [key]: next });
                  }}
                />
              );
            })}
          </section>
        )}
        {step === undefined ? null : (
          <div className="flex flex-wrap gap-2">
            {position === 0 ? null : (
              <Button
                onClick={() => {
                  go(-1);
                }}
              >
                {words.previous}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                go(1);
              }}
            >
              {words.next}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function AdapterOfProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const client = useApiClient();
  useDocumentTitle(words.title(projectName));
  const adapter = useQuery({
    queryKey: adapterQueryKey(projectId),
    queryFn: () => client.adapter(projectId),
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  const { data } = adapter;
  const [reading, setReading] = useState(0);
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <TextLink asChild className="self-start text-dense max-shell:min-h-11">
          <Link to={setupPath(projectId)}>{words.backToSetup}</Link>
        </TextLink>
        <h1 className="text-xl font-semibold tracking-title">{words.title(projectName)}</h1>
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
            <SkeletonRows label={words.sectionLoading} rows={5} />
          )
        ) : data.schema === null ? (
          <p className="text-dense text-pretty text-ink-muted">
            {words.noSchema(`${ADAPTER_SCHEMA_SKILL}/${ADAPTER_SCHEMA_FILE}`)}
          </p>
        ) : data.problems.some((problem) => problem.code === 'file_not_readable') ? (
          <Banner tone="danger" role="alert" icon={<WarningIcon active />}>
            {words.fileProblem}
          </Banner>
        ) : (
          <>
            <p className="text-dense text-pretty text-ink-muted">{words.intro}</p>
            <Wizard
              key={reading}
              onReadAgain={() => {
                void adapter.refetch().then(() => {
                  setReading((count) => count + 1);
                });
              }}
              projectId={projectId}
              adapter={{ ...data, schema: data.schema }}
            />
          </>
        )}
      </div>
    </div>
  );
}

export function AdapterPage() {
  const project = useRouteProject();
  if (project === null) return <UnknownProject />;
  return <AdapterOfProject key={project.id} projectId={project.id} projectName={project.name} />;
}
