import { style } from "@vanilla-extract/css";

export const overlay = style({
    position: "fixed",
    top: "0.75rem",
    right: "0.75rem",
    zIndex: 1000,
    opacity: 0.45,
    transition: "opacity 150ms ease",
    ":hover": {
        opacity: 1,
    },
    ":focus-within": {
        opacity: 1,
    },
});
