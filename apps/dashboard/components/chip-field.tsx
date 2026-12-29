import { X } from 'lucide-react';

/** Removable chips, then a field to add more. Enter or leaving the field adds what was typed, and Backspace in an empty one removes the last chip. */
export function ChipField({ label, placeholder, chips, draft, disabled, invalid, onDraft, onAdd, onRemove }: {
  label: string; placeholder: string; chips: string[]; draft: string; disabled?: boolean; invalid?: boolean;
  onDraft: (text: string) => void; onAdd: () => void; onRemove: (index: number) => void;
}) {
  return <>
    {chips.map((chip, i) => <span key={chip} className="flex h-6 max-w-full items-center rounded-md border border-input pl-2 text-sm font-medium text-foreground max-md:h-7">
      <span className="truncate">{chip}</span>
      <button type="button" disabled={disabled} aria-label={`Remove ${chip}`} onClick={() => onRemove(i)}
        className="grid h-full w-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"><X size={13} /></button>
    </span>)}
    <input aria-label={label} aria-invalid={invalid} data-slot="input-group-control" placeholder={placeholder} value={draft} disabled={disabled}
      autoCapitalize="none" autoComplete="off" enterKeyHint="done"
      className="h-6 min-w-24 flex-1 bg-transparent px-1 font-normal text-foreground outline-none placeholder:text-muted-foreground max-md:h-7 max-md:text-base"
      onChange={e => onDraft(e.target.value)} onBlur={onAdd}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          onAdd();
        }
        if (e.key === 'Backspace' && !draft && chips.length) onRemove(chips.length - 1);
      }} />
  </>;
}
