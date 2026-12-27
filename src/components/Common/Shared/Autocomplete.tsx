import * as React from "react";
import { cx } from "emotion";
import { Classes } from "@blueprintjs/core";
import "./Autocomplete.css";
import { css } from "emotion";

export interface AutocompleteProps {
    items: string[];
    placeholder?: string;
    name?: string;
    label?: string;
    disabled?: boolean;
    value: string;
    onChange: (e: { target: { value: string } }) => void;
    className?: string;
    rightElement?: React.ReactNode;
    /* @NOTE: this value should always be in conjunction with disabled
       it is used to obscure unimportant data, like Species when a Pokemon is an egg */
    makeInvisibleText?: boolean;
}

const renderItems = (
    visibleItems: string[],
    selectItem: (e: React.SyntheticEvent) => (value: string) => void,
    _innerValue: string,
    selectedValue: string,
) =>
    visibleItems.map((v, i) => {
        return (
            <li
                key={i}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(e) => selectItem(e)(v)}
                className={v === selectedValue ? "autocomplete-selected" : ""}
            >
                {v}
            </li>
        );
    });

const filter = (items, str) =>
    items?.filter((i) => i?.toLowerCase().startsWith(str.toLowerCase()));

const invisibleText = css`
    color: transparent !important;
`;

export function Autocomplete({
    label,
    name,
    placeholder,
    onChange,
    className,
    disabled,
    makeInvisibleText,
    items,
    // onInput,
    value,
    rightElement,
}: AutocompleteProps) {
    const inputId = React.useId();
    const [innerValue, setValue] = React.useState("");
    const [selectedValue, setSelectedValue] = React.useState("");
    const [isOpen, setIsOpen] = React.useState(false);
    // Initialize from props so keyboard navigation works immediately (before the first effect runs).
    const [visibleItems, setVisibleItems] = React.useState<string[]>(() => filter(items, value) ?? []);
    const listRef = React.useRef<HTMLUListElement>(null);
    const closeTimeoutRef = React.useRef<number | undefined>(undefined);
    const changeTimeoutRef = React.useRef<number | undefined>(undefined);

    const clearPendingChange = React.useCallback(() => {
        if (changeTimeoutRef.current) {
            window.clearTimeout(changeTimeoutRef.current);
            changeTimeoutRef.current = undefined;
        }
    }, []);

    const delayedValue = React.useCallback(
        (nextValue: string) => {
            clearPendingChange();
            changeTimeoutRef.current = window.setTimeout(() => {
                onChange({ target: { value: nextValue } });
                changeTimeoutRef.current = undefined;
            }, 300);
        },
        [clearPendingChange, onChange],
    );

    const commitValue = React.useCallback(
        (nextValue: string) => {
            clearPendingChange();
            setValue(nextValue);
            setVisibleItems(filter(items, nextValue));
            onChange({ target: { value: nextValue } });
        },
        [clearPendingChange, items, onChange],
    );

    React.useEffect(
        () => () => {
            clearPendingChange();
            window.clearTimeout(closeTimeoutRef.current);
        },
        [clearPendingChange],
    );
    // Met location passes a freshly spread array on every editor render.
    // History commits about 300ms after a save, so that render lands while
    // the next characters are only in this input. Sync from `value` only;
    // a new list identity must not throw those characters away.
    const itemsRef = React.useRef(items);
    itemsRef.current = items;

    React.useEffect(() => {
        setValue(value);
        setVisibleItems(filter(itemsRef.current, value));
        // setIsOpen(false);
    }, [value]);

    const changeEvent =
        (innerEvent: boolean = true) =>
        (e) => {
            if (innerEvent) {
                e.persist();
            }
            setValue(e.target.value);
            setVisibleItems(filter(items, e.target.value));
            delayedValue(e.target.value);
        };

    const handleMovement = (e) => {
        e?.preventDefault?.();
        if (!visibleItems?.length) {
            return;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const keyCode = (e as any)?.which ?? (e as any)?.keyCode ?? (e as any)?.nativeEvent?.keyCode;
        const isArrowUp = e?.key === "ArrowUp" || keyCode === 38;
        const direction = isArrowUp ? -1 : 1;

        setSelectedValue((prev) => {
            const currentIndex = visibleItems.indexOf(prev);
            const hasSelection = currentIndex !== -1;
            const proposedIndex = hasSelection
                ? currentIndex + direction
                : direction > 0
                  ? 0
                  : visibleItems.length - 1;
            const nextIndex = Math.min(
                Math.max(proposedIndex, 0),
                visibleItems.length - 1,
            );

            return visibleItems[nextIndex] ?? prev;
        });
        setIsOpen(true);
    };
    const openList = (_e) => {
        if (closeTimeoutRef.current) {
            window.clearTimeout(closeTimeoutRef.current);
            closeTimeoutRef.current = undefined;
        }
        setIsOpen(true);
        // Keep list in sync when reopening without changing the input value.
        setVisibleItems(filter(items, innerValue) ?? []);
    };
    const closeList = (e, nextValue = e.target.value) => {
        if (closeTimeoutRef.current) {
            window.clearTimeout(closeTimeoutRef.current);
        }
        closeTimeoutRef.current = window.setTimeout(() => {
            setIsOpen(false);
            // Keep visible items aligned to the last typed value; reopening will re-filter anyway.
            setVisibleItems(filter(items, nextValue) ?? []);
            setSelectedValue("");
            closeTimeoutRef.current = undefined;
        }, 250);
        setValue(nextValue);
    };
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        e.persist();
        setVisibleItems(filter(items, e.currentTarget.value));

        // Prefer modern `key` but keep keyCode/which compatibility (tests + older browsers).
        const keyCode =
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (e as any).which ?? (e as any).keyCode ?? (e as any).nativeEvent?.keyCode;
        const isEnter = e.key === "Enter" || keyCode === 13;
        const isBackspace = e.key === "Backspace" || keyCode === 8;
        const isEscape = e.key === "Escape" || keyCode === 27;
        const isTab = e.key === "Tab" || keyCode === 9;
        const isArrowUp = e.key === "ArrowUp" || keyCode === 38;
        const isArrowDown = e.key === "ArrowDown" || keyCode === 40;

        switch (true) {
            case isEnter:
                e.preventDefault();
                {
                    const nextValue =
                        selectedValue !== "" ? selectedValue : innerValue;
                    commitValue(nextValue);
                    closeList(e, nextValue);
                }
                break;
            case isBackspace:
                break;
            case isEscape:
            case isTab:
                closeList(e);
                break;
            case isArrowUp:
            case isArrowDown:
                handleMovement(e);
                break;
            default:
                setSelectedValue("");
                break;
        }
    };
    const selectItem = (e) => (value) => {
        if (closeTimeoutRef.current) {
            window.clearTimeout(closeTimeoutRef.current);
            closeTimeoutRef.current = undefined;
        }
        setIsOpen(false);
        setSelectedValue("");
        commitValue(value);
    };

    React.useEffect(() => {
        if (!selectedValue || !listRef.current) {
            return;
        }

        const selectedIndex = visibleItems.indexOf(selectedValue);
        if (selectedIndex < 0) {
            return;
        }

        const selectedNode = listRef.current.children[
            selectedIndex
        ] as HTMLElement | undefined;

        selectedNode?.scrollIntoView({ block: "nearest" });
    }, [selectedValue, visibleItems]);

    return (
        <div className="current-pokemon-input-wrapper editor-field autocomplete">
            {label && <label htmlFor={inputId}>{label}</label>}
            <div style={{ display: "flex", gap: "0.25rem", alignItems: "center" }}>
                <input
                    id={inputId}
                    autoComplete="off"
                    className={cx(Classes.INPUT, className, makeInvisibleText && invisibleText)}
                    onKeyDown={handleKeyDown}
                    onFocus={openList}
                    onClick={openList}
                    onBlur={(event) => {
                        if (changeTimeoutRef.current !== undefined) {
                            commitValue(event.currentTarget.value);
                        }
                        closeList(event);
                    }}
                    placeholder={placeholder}
                    name={name}
                    type="text"
                    onChange={changeEvent()}
                    value={innerValue}
                    disabled={disabled}
                    data-testid="autocomplete"
                    style={{ flex: 1, minWidth: 0 }}
                />
                {rightElement ? (
                    <span style={{ display: "inline-flex", alignItems: "center" }}>
                        {rightElement}
                    </span>
                ) : null}
            </div>
            {isOpen ? (
                <ul
                    className="autocomplete-items has-nice-scrollbars"
                    ref={listRef}
                >
                    {renderItems(
                        visibleItems,
                        selectItem,
                        innerValue,
                        selectedValue,
                    )}
                </ul>
            ) : null}
        </div>
    );
}
