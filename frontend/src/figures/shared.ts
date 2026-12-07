// The tab's one figure loader (loader.ts), emptied when the key changes
// or is removed (design 8.6: nothing fetched with one key is shown under
// another). With a new key the figures on the page are fetched again;
// with none, nothing is asked.
import { getKey, onKeyChange } from "../api/key";
import { FigureLoader } from "./loader";

export const figures = new FigureLoader();

onKeyChange(() => figures.reset(getKey() !== null));
