import {
  Badge,
  Button,
  ChevronIcon,
  ClaudeConfigIcon,
  cx,
  EmptyState,
  FOCUS_RING,
  FolderIcon,
  RootFolderIcon,
  ScrollArea,
  SkeletonRows,
  Spinner,
  UpLevelIcon,
} from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { breadcrumbOf } from './breadcrumb.ts';
import type { FolderListing } from './useFolderListing.ts';

const CRUMB_CLASSES = cx(
  'inline-flex min-h-8 items-center gap-1 rounded-sm px-1.5 text-sm text-ink hover:bg-raised',
  FOCUS_RING,
);
const FOLDER_CLASSES = cx(
  'flex min-h-10 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-sm px-2 py-1 text-left text-sm text-ink',
  'transition-colors duration-150 hover:bg-raised max-shell:min-h-11',
  FOCUS_RING,
);

export function FolderBrowser({ listing, openFolder }: FolderListing) {
  const folder = listing.data;
  return (
    <>
      {folder === undefined ? null : (
        <div data-tour="project-browser" className="flex flex-col gap-4">
          <nav aria-label={messages.addProject.breadcrumb}>
            <ol className="flex flex-wrap items-center gap-0.5">
              <li>
                <button
                  type="button"
                  className={CRUMB_CLASSES}
                  onClick={() => {
                    openFolder('/');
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
                      openFolder(crumb.path);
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
                openFolder(folder.parent);
              }}
            >
              <UpLevelIcon size="button" />
              {messages.addProject.up}
            </Button>
            {listing.isFetching ? <Spinner label={messages.loading} /> : null}
          </div>
          {folder.entries.length === 0 ? (
            <EmptyState title={messages.addProject.emptyFolder} className="h-56 justify-center" />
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
                        openFolder(entry.path);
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
    </>
  );
}
