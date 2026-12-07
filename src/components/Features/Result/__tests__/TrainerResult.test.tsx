import * as React from "react";
import { render, screen } from "utils/testUtils";
import { TrainerResultBase, isCustomCheckpointImage } from "../TrainerResult";
import { styleDefaults } from "utils";

describe("<TrainerResult />", () => {
    it("uses a custom version name in the badge and default title", () => {
        render(
            <TrainerResultBase
                orientation="vertical"
                checkpoints={[]}
                trainer={{ badges: [] }}
                game={{ name: "FireRed", customName: "Radical Red" }}
                style={{
                    ...styleDefaults,
                    displayBadges: false,
                    displayRules: false,
                }}
                rules={[]}
            />,
        );

        expect(screen.getByText("Radical Red")).toBeDefined();
        expect(screen.getByText("Radical Red Nuzlocke")).toBeDefined();
        expect(screen.queryByText("FireRed Nuzlocke")).toBeNull();
    });
});
import { describe, expect, it } from "vitest";



describe(isCustomCheckpointImage.name, () => {
    it("identifies uploaded and remote checkpoint images", () => {
        expect(isCustomCheckpointImage("https://example.com/badge.png")).toBe(
            true,
        );
        expect(isCustomCheckpointImage("data:image/png;base64,badge")).toBe(
            true,
        );
        expect(isCustomCheckpointImage("boulder-badge")).toBe(false);
    });
});

