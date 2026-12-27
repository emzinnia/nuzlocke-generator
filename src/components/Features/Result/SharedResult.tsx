import * as React from "react";
import type { Pokemon } from "models";
import type { State } from "state";
import { useSelector } from "store/reactZustand";
import { sharedResultCSS, sharedTeamHTML } from "utils/sharedLayout";
import { TeamPokemon } from "components/Pokemon/TeamPokemon/TeamPokemon";
import { useTeamTemplate } from "components/Pokemon/TeamPokemon/TeamPokemon2";

export function SharedTeamMember({ pokemon }: { pokemon: Pokemon }) {
    const { style, view } = useTeamTemplate(pokemon);
    const content = sharedTeamHTML(style.customTeamHTML, view);
    return content ? (
        <div className="pokemon-member-wrapper" dangerouslySetInnerHTML={{ __html: content }} />
    ) : (
        <TeamPokemon pokemon={pokemon} />
    );
}

// Keep the editor and the preview toolbar outside both the selector scope and
// the paint boundary. The ref remains on the actual result for PNG export.
const SharedResult = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(
    (props, ref) => {
        const css = useSelector((state: State) => state.style.customCSS);
        const scoped = React.useMemo(() => sharedResultCSS(css), [css]);
        return (
            <div
                data-shared-layout=""
                style={{ contain: "paint", width: "max-content", minWidth: "100%" }}
            >
                <style>{scoped}</style>
                <div {...props} ref={ref} />
            </div>
        );
    },
);
SharedResult.displayName = "SharedResult";
export default SharedResult;
