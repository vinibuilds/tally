import { createContext, useContext } from "react";
import { dictionaries, type Strings } from "./lib/strings";

export const StringsContext = createContext<Strings>(dictionaries.en);
export const useStrings = () => useContext(StringsContext);
