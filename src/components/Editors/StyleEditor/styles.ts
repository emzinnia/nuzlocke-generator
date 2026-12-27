import { css } from "emotion";

export const colorTextInput_dark = css`
    background: rgba(16, 22, 26, 0.3);
    color: #eee;
`;

export const colorInput = css`
    background: #fff;
    border-radius: 50%;
    border: none;
    height: 1rem;
    margin-left: 0.25rem;
    padding: 0;
    width: 1rem;
    -webkit-apperance: none;
    user-select: none;
    -moz-user-select: none;
    &::-webkit-color-swatch {
        border: none;
        border-radius: 50%;
        padding: 0;
    }
    &::-webkit-color-swatch-wrapper {
        border: none;
        border-radius: 50%;
        padding: 0;
    }
`;

export const colorEditWrapper = css`
    align-items: center;
    display: flex;
    input[type="text"] {
        padding-left: 0.5rem;
    }
`;

export const dialog = css`
    padding-bottom: 0 !important;
    width: 60% !important;
`;
