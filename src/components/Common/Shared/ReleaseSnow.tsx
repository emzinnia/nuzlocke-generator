import * as React from "react";
import "./ReleaseSnow.css";

// Each character is one pixel of the flake.
const SPRITES = [
    [
        "....#....",
        "..#.#.#..",
        ".#..#..#.",
        "...###...",
        "#########",
        "...###...",
        ".#..#..#.",
        "..#.#.#..",
        "....#....",
    ],
    ["#..#..#", ".#.#.#.", "..###..", "#######", "..###..", ".#.#.#.", "#..#..#"],
    ["..#..", "#.#.#", ".###.", "#.#.#", "..#.."],
    [".#.", "###", ".#."],
].map((rows) => ({
    size: rows.length,
    path: rows
        .flatMap((row, y) =>
            [...row].map((pixel, x) => (pixel === "#" ? `M${x} ${y}h1v1h-1z` : "")),
        )
        .join(""),
}));

const FLAKES = Array.from({ length: 40 }, (_, i) => {
    const sprite = SPRITES[i % SPRITES.length];
    const pixelSize = 2 + (i % 3);
    const duration = 9 + ((i * 7) % 10);
    return {
        ...sprite,
        width: sprite.size * pixelSize,
        style: {
            // Golden-ratio steps spread the flakes without visible columns.
            left: `${((i * 61.8) % 100).toFixed(1)}%`,
            opacity: 0.5 + pixelSize / 8,
            animationDuration: `${duration}s`,
            // Negative delays start the flakes partway down the screen.
            animationDelay: `-${((i * 3.7) % duration).toFixed(1)}s`,
        },
    };
});

export const ReleaseSnow = () => (
    <div className="release-snow" data-testid="release-snow" aria-hidden="true">
        {FLAKES.map(({ size, path, width, style }, i) => (
            <svg
                key={i}
                className="release-snowflake"
                viewBox={`0 0 ${size} ${size}`}
                width={width}
                height={width}
                style={style}
            >
                <path d={path} />
            </svg>
        ))}
    </div>
);
