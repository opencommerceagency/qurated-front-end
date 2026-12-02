import { createContext, useContext } from 'react';
import {
  ScreenId,
  ProductRecord,
  SourceDocument,
  EnrichmentRun,
  TemplateFieldSpec,
  UserPreferences,
} from '../types/catalog';

export interface WorkspaceContextValue {
  activeScreen: ScreenId;
  setActiveScreen: (screen: ScreenId) => void;
  isConnected: boolean;
  merchantId: string;
  setMerchantId: (id: string) => void;
  products: ProductRecord[];
  activeProductIndex: number;
  setActiveProductIndex: (idx: number) => void;
  toggleApproveField: (productId: string, fieldId: string) => void;
  updateFieldValue: (productId: string, fieldId: string, newValue: string) => void;
  sources: SourceDocument[];
  toggleArchiveSource: (sourceId: string) => void;
  runs: EnrichmentRun[];
  triggerSampleRun: () => void;
  templateFields: TemplateFieldSpec[];
  selectedTemplateId: string | null;
  setSelectedTemplateId: (id: string | null) => void;
  preferences: UserPreferences;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const useWorkspace = () => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
};
