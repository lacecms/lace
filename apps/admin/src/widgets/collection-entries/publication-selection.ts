export interface PublicationSelectionControls {
  readonly ids: ReadonlySet<string>;
  readonly disabled: boolean;
  issue(id: string): string | undefined;
  toggle(ids: readonly string[], checked: boolean): void;
}

export interface ReviewedRow {
  entryId: string;
  label: string;
  revision: number;
}
