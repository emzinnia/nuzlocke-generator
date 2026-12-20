import * as React from "react";
import { cx } from "emotion";

export function CurrentPokemonLayoutItem({
    className,
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return <div className={cx("pokemon-fields", className)}>{children}</div>;
}
