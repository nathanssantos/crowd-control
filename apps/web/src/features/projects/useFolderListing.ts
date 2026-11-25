import type { DirectoryListing } from '@crowd-control/protocol';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../panelContext.ts';

export interface FolderListing {
  listing: UseQueryResult<DirectoryListing>;
  openFolder: (path: string | null) => void;
}

export function useFolderListing(): FolderListing {
  const client = useApiClient();
  const [path, openFolder] = useState<string | null>(null);
  const listing = useQuery({
    queryKey: ['directories', path],
    queryFn: () => client.directories(path),
    placeholderData: keepPreviousData,
  });
  return { listing, openFolder };
}
