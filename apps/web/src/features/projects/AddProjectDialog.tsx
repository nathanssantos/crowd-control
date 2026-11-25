import {
  Badge,
  Button,
  ClaudeConfigIcon,
  cx,
  Dialog,
  EmptyState,
  ChevronIcon,
  FOCUS_RING,
  FolderIcon,
  RootFolderIcon,
  ScrollArea,
  SkeletonRows,
  Spinner,
  TextField,
  UpLevelIcon,
} from '@crowd-control/ui';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { breadcrumbOf, folderNameOf } from './breadcrumb.ts';

const CRUMB_CLASSES = cx(
  'inline-flex min-h-8 items-center gap-1 rounded-sm px-1.5 text-sm text-ink hover:bg-raised',
  FOCUS_RING,
);
const FOLDER_CLASSES = cx(
  'flex min-h-10 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-sm px-2 py-1 text-left text-sm text-ink',
  'transition-colors duration-150 hover:bg-raised max-shell:min-h-11',
  FOCUS_RING,
);

export interface AddProjectDialogProps {
  onClose: () => void;
}

export function AddProjectDialog({ onClose }: AddProjectDialogProps) {
  const client = useApiClient();
  const [path, setPath] = useState<string | null>(null);
  const [name, setName] = useState('');
  const registrationInFlight = useRef(false);

  const listing = useQuery({
    queryKey: ['directories', path],
    queryFn: () => client.directories(path),
    placeholderData: keepPreviousData,
  });

  const registration = useMutation({
    mutationFn: (folderPath: string) => {
      const typedName = name.trim();
      return client.registerProject({
        path: folderPath,
        ...(typedName === '' ? {} : { name: typedName }),
      });
    },
    onSuccess: () => {
      onClose();
      signalGuide('project-added');
    },
    onSettled: () => {
      registrationInFlight.current = false;
    },
  });

  useEffect(() => {
    signalGuide('project-dialog-opened');
  }, []);

  const register = (folderPath: string) => {
    if (registrationInFlight.current) return;
    registrationInFlight.current = true;
    registration.mutate(folderPath);
  };

  const folder = listing.data;
  const footer =
    folder === undefined
      ? {}
      : {
          footer: (
            <span data-tour="project-confirm" className="inline-flex">
              <Button
                variant="primary"
                disabled={registration.isPending}
                onClick={() => {
                  register(folder.path);
                }}
              >
                {registration.isPending
                  ? messages.addProject.submitting
                  : messages.addProject.submit}
              </Button>
            </span>
          ),
        };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={messages.addProject.title}
      description={messages.addProject.description}
      closeLabel={messages.close}
      {...footer}
    >
      <div className="flex flex-col gap-4">
        {folder === undefined ? null : (
          <>
            <div data-tour="project-browser" className="flex flex-col gap-4">
              <nav aria-label={messages.addProject.breadcrumb}>
                <ol className="flex flex-wrap items-center gap-0.5">
                  <li>
                    <button
                      type="button"
                      className={CRUMB_CLASSES}
                      onClick={() => {
                        setPath('/');
                      }}
                    >
                      <RootFolderIcon />
                      {messages.addProject.root}
                    </button>
                  </li>
                  {breadcrumbOf(folder.path).map((crumb, index, crumbs) => (
                    <li key={crumb.path} className="flex items-center gap-0.5">
                      <ChevronIcon className="text-ink-muted" />
                      <button
                        type="button"
                        className={CRUMB_CLASSES}
                        {...(index === crumbs.length - 1 ? { 'aria-current': 'location' } : {})}
                        onClick={() => {
                          setPath(crumb.path);
                        }}
                      >
                        {crumb.label}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={folder.parent === null}
                  onClick={() => {
                    setPath(folder.parent);
                  }}
                >
                  <UpLevelIcon size="button" />
                  {messages.addProject.up}
                </Button>
                {listing.isFetching ? <Spinner label={messages.loading} /> : null}
              </div>
              {folder.entries.length === 0 ? (
                <EmptyState
                  title={messages.addProject.emptyFolder}
                  className="h-56 justify-center"
                />
              ) : (
                <ScrollArea
                  label={messages.addProject.foldersLabel}
                  className="rounded-md border border-line"
                  viewportClassName="h-56"
                >
                  <ul className="flex flex-col p-1">
                    {folder.entries.map((entry) => (
                      <li key={entry.path}>
                        <button
                          type="button"
                          className={FOLDER_CLASSES}
                          onClick={() => {
                            setPath(entry.path);
                          }}
                        >
                          <FolderIcon className="text-ink-muted" />
                          <span className="min-w-24 flex-1 truncate">{entry.name}</span>
                          {entry.hasClaudeConfig ? (
                            <Badge tone="accent">
                              <ClaudeConfigIcon size="small" />
                              {messages.addProject.hasClaudeConfig}
                            </Badge>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              )}
            </div>
            <div data-tour="project-name">
              <TextField
                label={messages.addProject.nameLabel}
                hint={messages.addProject.nameHint}
                placeholder={folderNameOf(folder.path)}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </div>
          </>
        )}
        {listing.isPending ? <SkeletonRows label={messages.loading} rows={5} /> : null}
        {listing.isError ? (
          <FailureNotice
            summary={messages.addProject.listFailed}
            error={listing.error}
            onRetry={() => {
              void listing.refetch();
            }}
          />
        ) : null}
        {registration.isError ? (
          <FailureNotice summary={messages.addProject.failed} error={registration.error} />
        ) : null}
      </div>
    </Dialog>
  );
}
