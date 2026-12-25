import { portraits } from "./trainer.ts";

const images = import.meta.glob<string>(
  "./img/{brendan,dawn,ethan,leaf,lyra,may,moon,nate,red,rosa}.jpg",
  { eager: true, import: "default" },
);
export const portraitChoices = portraits.map((value) => ({
  value,
  icon: images["./img/" + value.toLowerCase() + ".jpg"],
}));
export const trainerPortrait = (name: string) =>
  portraitChoices.find((c) => c.value.toLowerCase() === name.toLowerCase())?.icon;
