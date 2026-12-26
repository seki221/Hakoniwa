# 観察UIと個体の追跡

[ObservationHud](../../src/components/ObservationHud.tsx) では世界全体、[CreatureInspector](../../src/components/CreatureInspector.tsx) では一体の状態を扱う。行動名や死因の文言は [observation.ts](../../src/simulation/observation.ts) と照合する。

- 水場に向かう途中と実際の飲水を見分けられるか確認する。理由を表示する場合、推測を確定した行動理由として出さない。
- 出生・死亡の集計は観察開始時点を意識する。再読込後も世界の全履歴が見えると誤解させない。
- 個体の選択では観察用の key と個体IDの違いに注意する。死亡、再選択、画面幅が狭い場合を試す。
