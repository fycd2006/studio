import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { assigneeLabel, keepAssigneeBindings, matchAssignee, nicknameKey, resolveAssigneeWithNickname, splitPersonnel } from "@/lib/plan-personnel";
import { cn } from "@/lib/utils";
import type { PlanAssignee } from "@/types/plan";

interface Props {
  label: string;
  value: PlanAssignee[];
  nicknames: ReadonlyMap<string, string>;
  realNames?: ReadonlyMap<string, string>;
  byName: ReadonlyMap<string, readonly string[]> | undefined;
  accountHints: ReadonlyMap<string, string>;
  directoryReady: boolean;
  disabled: boolean;
  inputClassName?: string;
  inlineSuggestions?: boolean;
  onUpdate: (assignees: PlanAssignee[]) => void;
  onFocus: () => void;
  onBlur: () => void;
}

export function PlanAssigneeInput({
  label, value, nicknames, realNames, byName, accountHints, directoryReady, disabled, inputClassName, inlineSuggestions, onUpdate, onFocus, onBlur,
}: Props) {
  const statusId = useId();
  const listboxId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const suggestions = useRef<HTMLUListElement>(null);
  const entries = useRef<PlanAssignee[]>([]);
  const dirtyRef = useRef(false);
  const onUpdateRef = useRef(onUpdate);
  const nicknamesRef = useRef(nicknames);
  const byNameRef = useRef(byName);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  onUpdateRef.current = onUpdate;
  nicknamesRef.current = nicknames;
  byNameRef.current = byName;

  function flushPending() {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      const matched = entries.current.map(entry =>
        resolveAssigneeWithNickname(entry, nicknamesRef.current, byNameRef.current),
      );
      onUpdateRef.current(matched);
    }
  }

  useEffect(() => {
    return () => {
      flushPending();
    };
  }, []);
  const displayed = value.map(entry => ({
    ...entry,
    name: entry.uid ? nicknames.get(entry.uid) ?? entry.name : entry.name,
  }));
  const tokens = draft?.split(/[、,，;；]+/) ?? [];
  const entryIndex = tokens.slice(0, activeIndex).filter(token => token.trim()).length;
  const active = entries.current[entryIndex];
  const query = nicknameKey(tokens[activeIndex] ?? "");
  const options = (() => {
    if (!suggestionsOpen || draft === null || !query || !directoryReady) return [];
    const rank = (nickname: string, realName?: string) => {
      const nKey = nicknameKey(nickname);
      const rKey = realName ? nicknameKey(realName) : "";
      if (nKey === query || (rKey && rKey === query)) return 0;
      if (nKey.startsWith(query) || (rKey && rKey.startsWith(query))) return 1;
      return 2;
    };
    const candidates = [...nicknames]
      .map(([uid, nickname]) => ({ uid, nickname, realName: realNames?.get(uid) }))
      .filter(({ nickname, realName }) =>
        nicknameKey(nickname).includes(query) || (!!realName && nicknameKey(realName).includes(query)),
      )
      .sort((a, b) =>
        rank(a.nickname, a.realName) - rank(b.nickname, b.realName) ||
        a.nickname.localeCompare(b.nickname, "zh-Hant"),
      );
    if (
      candidates.length === 1 &&
      active?.uid === candidates[0].uid &&
      nicknameKey(candidates[0].nickname) === query
    ) {
      return [];
    }
    return candidates;
  })();
  const clampedHighlight = options.length > 0 ? Math.min(highlightedIndex, options.length - 1) : -1;
  const highlightedOption = clampedHighlight >= 0 ? options[clampedHighlight] : undefined;
  const optionId = (uid: string) => `${listboxId}-opt-${uid}`;

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  const unresolved = directoryReady && byName ? value.filter(entry => !matchAssignee(entry, byName).uid) : [];
  const showUnresolved = draft === null && unresolved.length > 0;

  function updateActiveIndex(element: HTMLInputElement) {
    const beforeCursor = element.value.slice(0, element.selectionStart ?? element.value.length);
    setActiveIndex(beforeCursor.split(/[、,，;；]+/).length - 1);
  }

  function choose(uid: string, name: string) {
    tokens[activeIndex] = name;
    const next = tokens.join("、");
    const updated = keepAssigneeBindings(tokens.map(token => token.trim()).filter(Boolean), entries.current);
    updated[entryIndex] = { name, uid };
    entries.current = updated;
    dirtyRef.current = false;
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraft(next);
    onUpdate(updated);
    input.current?.focus();
    setSuggestionsOpen(false);
  }

  return (
    <div className="relative min-w-0" onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (draft !== null) {
        const matched = entries.current.map(entry => resolveAssigneeWithNickname(entry, nicknames, byName));
        const resolvedChanged = matched.some((entry, index) => entry.uid !== entries.current[index]?.uid || entry.name !== entries.current[index]?.name);
        if (dirtyRef.current || resolvedChanged) {
          dirtyRef.current = false;
          onUpdate(matched);
        }
      }
      setDraft(null);
      setSuggestionsOpen(false);
      onBlur();
    }} onKeyDown={event => {
      if (event.key === "Escape" && options.length) {
        event.preventDefault();
        input.current?.focus();
        setSuggestionsOpen(false);
      }
    }}>
      <Input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={options.length > 0 ? listboxId : undefined}
        aria-activedescendant={highlightedOption ? optionId(highlightedOption.uid) : undefined}
        aria-describedby={showUnresolved ? statusId : undefined}
        autoComplete="off"
        placeholder="輸入本名或營隊綽號"
        disabled={disabled}
        value={draft ?? displayed.map(entry => entry.name).join("、")}
        onFocus={event => {
          if (draft === null) {
            entries.current = displayed;
            dirtyRef.current = false;
            setDraft(event.currentTarget.value);
            setSuggestionsOpen(true);
            onFocus();
          }
          updateActiveIndex(event.currentTarget);
        }}
        onSelect={event => updateActiveIndex(event.currentTarget)}
        onClick={() => setSuggestionsOpen(true)}
        onChange={event => {
          const next = event.currentTarget.value;
          entries.current = keepAssigneeBindings(splitPersonnel(next), entries.current);
          dirtyRef.current = true;
          setDraft(next);
          setSuggestionsOpen(true);
          updateActiveIndex(event.currentTarget);
          // 停打 400ms 後自動送出，避免每個按鍵都觸發交易，同時保留焦點停留時的自動儲存行為。
          if (debounceRef.current !== null) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(flushPending, 400);
        }}
        onKeyDown={event => {
          if (event.key === "ArrowDown" && !disabled) {
            event.preventDefault();
            setSuggestionsOpen(true);
            if (options.length > 0) {
              setHighlightedIndex((prev) => (prev + 1) % options.length);
            }
          }
          if (event.key === "ArrowUp" && !disabled && options.length > 0) {
            event.preventDefault();
            setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length);
          }
          if (event.key === "Enter") {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.preventDefault();
            if (highlightedOption) choose(highlightedOption.uid, highlightedOption.nickname);
            else event.currentTarget.blur();
          }
          if (event.key === "Escape" && !options.length) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        className={cn("bg-card", inputClassName)}
      />
      {options.length > 0 && (
        <ul ref={suggestions} id={listboxId} role="listbox" aria-label={label + "配對建議"}
          className={cn(
            "overflow-y-auto overscroll-contain rounded-xl border border-stone-200/90 dark:border-white/15 bg-white/95 dark:bg-[#14191C]/95 backdrop-blur-xl p-1.5 text-popover-foreground shadow-xl",
            inlineSuggestions
              ? "mt-1.5 max-h-44 shadow-md"
              : "absolute inset-x-0 top-11 z-20 mt-1 max-h-56 md:top-10",
          )}>
          {options.map(({ uid, nickname, realName }, index) => {
            const selected = active?.uid === uid;
            const highlighted = index === clampedHighlight;
            const initial = (nickname || realName || "?").trim().slice(0, 1).toUpperCase();
            return (
              <li key={uid} id={optionId(uid)} role="option" aria-selected={highlighted}>
                <button type="button" disabled={disabled}
                  tabIndex={-1}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted/80 active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-9",
                    (selected || highlighted) && "bg-orange-500/10 text-foreground",
                  )}
                  onKeyDown={event => {
                    const buttons = Array.from(suggestions.current?.querySelectorAll("button") ?? []);
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      const next = (index + 1) % options.length;
                      setHighlightedIndex(next);
                      buttons[next]?.focus();
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      if (index === 0) input.current?.focus();
                      else {
                        setHighlightedIndex(index - 1);
                        buttons[index - 1]?.focus();
                      }
                    }
                  }}
                  onClick={() => choose(uid, nickname)}>
                  <span className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold leading-none",
                    selected
                      ? "bg-orange-500 text-white"
                      : "bg-stone-100 text-stone-600 dark:bg-white/10 dark:text-stone-300",
                  )}>
                    {initial}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                    <span className="break-all font-medium">{nickname}</span>
                    {realName && nicknameKey(realName) !== nicknameKey(nickname) && (
                      <span className="min-w-0 max-w-full break-all rounded bg-stone-100/90 px-1.5 py-0.5 text-xs text-muted-foreground dark:bg-white/10">
                        {realName}
                      </span>
                    )}
                    {(byName?.get(nicknameKey(nickname))?.length ?? 0) > 1 && (
                      <span className="break-all text-xs text-muted-foreground">
                        {accountHints.get(uid) ?? "帳號"} · {uid.slice(-6)}
                      </span>
                    )}
                  </div>
                  {selected && <Check className="ml-auto size-4 shrink-0 text-orange-500" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {showUnresolved && (
        <p id={statusId} className="mt-1.5 flex items-start gap-1.5 rounded-md border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{unresolved.map(entry => assigneeLabel(entry, nicknames, byName, true)).join("、")}</span>
        </p>
      )}
    </div>
  );
}
