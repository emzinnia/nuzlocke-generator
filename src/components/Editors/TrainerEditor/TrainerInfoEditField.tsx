import * as React from "react";
import { Classes } from "@blueprintjs/core";
import { debounce } from "utils/debounce";

type TrainerChange = React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>;

export interface TrainerInfoEditFieldProps {
    label: React.ReactNode;
    name: string;
    placeholder: string;
    onEdit?: (e: TrainerChange) => void;
    onInput?: (e: React.FormEvent<HTMLInputElement>) => void;
    value?: string;
    element?: (
        inputProps: Omit<TrainerInfoEditFieldProps, "element">,
    ) => React.ReactNode;
}

export function TrainerInfoEditField({
    label,
    name,
    placeholder,
    onEdit,
    // onInput,
    value,
    element,
}: TrainerInfoEditFieldProps) {
    const id = React.useId();
    const [innerValue, setValue] = React.useState(value ?? "");
    const onEditRef = React.useRef(onEdit);
    onEditRef.current = onEdit;

    // The editor passes a new onEdit whenever any store update re-renders it.
    // Recreating this debounce on that identity cancelled in-progress typing and
    // snapped the field back to the last saved value (history commits do this
    // about 300ms after each keystroke).
    const delayedValue = React.useMemo(
        () =>
            debounce((e: TrainerChange) => {
                onEditRef.current?.(e);
            }, 300),
        [],
    );

    React.useEffect(() => {
        delayedValue.cancel();
        setValue(value ?? "");
    }, [delayedValue, value]);

    React.useEffect(() => () => delayedValue.cancel(), [delayedValue]);

    const onChange = (e: TrainerChange) => {
        e.persist();
        setValue(e.target.value);
        delayedValue(e);
    };
    const fieldProps = {
        id,
        className: Classes.INPUT,
        value: innerValue,
        onChange,
        onBlur: () => delayedValue.flush(),
        placeholder,
        name,
    };

    return (
        <div className={`editor-field trainer-info-field trainer-field-${name}`}>
            <label htmlFor={element ? undefined : id}>{label}</label>
            {element ? (
                element({
                    label,
                    name,
                    placeholder,
                    onEdit,
                    /*onInput,*/ value: innerValue,
                })
            ) : name === "notes" ? (
                <textarea {...fieldProps} rows={1} />
            ) : (
                <input {...fieldProps} type="text" />
            )}
        </div>
    );
}
