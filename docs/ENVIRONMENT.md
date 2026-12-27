# 地形・天気と資源

## 現行の水場

[水場の型](../src/types/waterSource.ts) は、地形として残るくぼみ WaterBasin と、その中の水 WaterSource に分かれる。水が減ると容量に対する残量の割合で水面が下がる。

| 条件 | 飲水候補 |
| --- | --- |
| 池または川で CLEAN かつ水量が正 | 対象。個体が行き先に選ぶには知識も必要 |
| 湿地 MARSH | 水質にかかわらず対象外 |
| 汚染、枯渇、水量ゼロ、対応する地形なし | 対象外 |

水質と量は isDrinkableWaterSource、地形の絞り込みは [getDrinkableWaterTargets](../src/simulation/systems/waterKnowledge.ts) が担う。川は判定上の対応種別。初期生成の種類は [生成処理](../src/simulation/systems/waterSourceSpawning.ts) で別に確認する。

[水量更新](../src/simulation/systems/waterSourceLifecycle.ts) では降雨、蒸発、飲水を扱う。草と植物食はそれぞれ消費後の再生処理を持つ。雨量を変える実験では水量と採食量を別々に記録し、雨が直接すべての植物に効くとは仮定しない。

天候には晴れ、曇り、雨、雪、霧があり、降雨・降雪を画面に表示する。現段階では積雪や融雪、増水や浸水は計算せず、雪の降水量も既存の水量更新に直接反映される。

## 地面と表示の確認

観察領域の外側には、地表の縁から丘と山へ続く描画用の地形を置く。降水も描画で表現し、雨は風に傾く筋、雪は遠近で大きさの異なる粒として見せる。

観察カメラは水平から約5度見下ろすところまで下げられる。箱庭の地面と周辺の丘の高さに合わせてカメラを持ち上げ、地表より上から観察できるようにする。

[地形の高さと環境値](../src/simulation/systems/environment.ts) を [地形メッシュ](../src/simulation/systems/terrainMesh.ts) と照合する。満水・減水・枯渇の各状態で、岸の高さ、個体の足元、飲水が始まる距離を同じ座標で確認する。
