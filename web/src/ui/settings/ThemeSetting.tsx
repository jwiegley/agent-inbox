// Settings' choice of theme (the look-and-feel addendum, 2.2 and 4.7): the
// system's own scheme, light or dark, as a segmented control: a group, named
// by the setting's heading, of three buttons that each say whether they are
// the one chosen. It is a function of its props and keeps nothing: the choice
// is the theme controller's, which puts it on the page and in the settings.
import type { VNode } from "preact";
import * as L from "../../core/lines";
import { THEMES } from "../../core/store/settings";
import type { Theme } from "../../core/store/settings";
import { Button } from "../look/Button";

export interface ThemeSettingProps {
  // The choice in force.
  theme: Theme;
  // A choice was pressed, the one in force among them.
  onChoose: (theme: Theme) => void;
}

// The id of the setting's heading, which names the group.
const LABEL_ID = "theme-label";

// Each choice's word.
const WORDS: Readonly<Record<Theme, string>> = { system: L.themeSystem, light: L.themeLight, dark: L.themeDark };

export function ThemeSetting({ theme, onChoose }: ThemeSettingProps): VNode {
  return (
    <section class="setting" data-testid="theme-setting">
      <h2 class="label" id={LABEL_ID}>{L.theme}</h2>
      <div class="seg" role="group" aria-labelledby={LABEL_ID}>
        {THEMES.map((choice) => (
          <Button key={choice} pressed={choice === theme} testid={"theme-" + choice} onClick={() => onChoose(choice)}>
            {WORDS[choice]}
          </Button>
        ))}
      </div>
    </section>
  );
}
