# fruit-tools

## 日文教室雲端同步

日文教室使用 Firebase Authentication 與 Realtime Database。雲端紀錄位於
`/fruitToolsJapaneseV1/<Firebase UID>`。登入後會使用該帳號的紀錄，登出後會回到此瀏覽器原有的本機紀錄。
如要匯入舊進度，請在登入後選擇「合併此瀏覽器的本機紀錄」。原始本機紀錄仍可在登出後匯出。

### Firebase 上線設定

1. 在 `fir-config-276df` 的 Authentication 啟用 Google 登入，並在 Authorized domains 加入
   `chiayiou56-lab.github.io`。
2. 在目標 Realtime Database 檢查根層與 `fruitToolsJapaneseV1` 是否有上層授權。
   若上層允許其他人讀取或寫入，子層 UID 規則無法收回該權限。應先把廣泛授權移到實際需要的個別路徑，
   或使用獨立且規則已驗證的資料庫，再啟用同步。
   網頁會先檢查未登入及已登入的訪客是否都無法讀取另一個帳號的測試路徑。這項檢查若未通過，網頁
   會暫停雲端同步。跨帳號寫入權限仍須在 Rules Playground 或 Emulator 驗證。
3. 將 [規則範例](firebase-japanese.rules.example.json) 中的 `fruitToolsJapaneseV1` 節點合併進現有規則。
   保留其他路徑的規則，避免用範例整份覆蓋正式設定。若專案強制資料庫 App Check，須先完成此網頁的
   App Check 整合。
4. 在 Rules Playground 或 Emulator 驗證未登入及帳號 B 無法讀寫帳號 A 的路徑。確認帳號 A 可在
   自己的路徑讀取及交易寫入、錯誤資料會被拒絕，且原有應用仍能存取各自的路徑。
5. 在手機及 iPad 以同一 Google 帳號測試打卡、取消收藏、清除錯題及離線後重新連線；另以第二個
   帳號確認資料分開。Google 登入應從一般瀏覽器開啟，並允許登入彈出視窗。

已學習與打卡紀錄會合併。收藏與錯題依項目的版本處理衝突，使用 Firebase 伺服器時間差調整裝置時間，
同版本時間以隨機識別碼決定順序。取消收藏及清除錯題會留下版本標記，舊裝置或本機首次合併時不會
重新加入已清除的項目。離線變更保存在目前瀏覽器，並在同一帳號恢復連線後以交易合併。
