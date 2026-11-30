<h1 align="center">

<code>[Imaginary World](https://hakoniwa-inky.vercel.app/)</code>(仮題)</h1>



## 本作について
箱庭型の生物の行動シミュレーションを用途に制作しています
プレイヤーの概念は持ちません、さながら金魚鉢を眺めるごとく画面の中の生き物や風景の移り変わりを観察するものとなります

## 起動と保存
<!-- - `.env.example` を参考に `.env.local` へ実際のSupabase URLと公開キーを設定し、`npm run dev` で起動します。秘密キーはブラウザへ設定しません。 -->
<!-- - 世界全体は `world_snapshots.state` へ保存し、最新5件を保持します。`creatures` / `species_profiles` テーブルへの個別保存・設定読込は未接続です。 -->
<!-- - 同じtick・同じ内容の再送は重複を作りません。別内容との競合や古い画面からの保存では進行と自動保存を停止し、再読込を案内します。複数画面のリアルタイム同期は実装していません。
- 非表示タブではシミュレーションと定期保存を休止します。0体の保存データも有効な世界として復元し、自動で個体を再投入しません。
- `npm run test:persistence` で実SDKと模擬HTTPを使った保存・復元・認証の回帰検証を実行します。実DBには書き込みません。`npm run lint` / `npm run build` も実行します。 -->

## 作成環境
- <code>[@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react)</code>：<code>8.1.0 </code>
 <!-- uses [Oxc](https://oxc.rs) -->
- <code>[@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc)</code>
<!-- uses [SWC](https://swc.rs/) -->
- <code>node</code>：<code>v22.22.2</code>
- <code>typescript</code>：<code>6.0.2</code>
- <code>[React](https://ja.react.dev)</code>：<code>19.2.7 </code>
- <code>[Three](https://threejs.org)</code>：<code>0.185.1</code>
- <code>[React Three Fiber](https://r3f.docs.pmnd.rs/getting-started/introduction)</code>：<code>9.6.1</code>
- <code>[React-three/drei](https://github.com/pmndrs/drei)</code>：<code>10.7.7.4</code>
- <code>[React-three/rapier](https://github.com/pmndrs/react-three-rapier)</code>：<code>2.2.0</code>

## ライセンス

License_free(今の所、変な使い方やトラブルがなければですが)
