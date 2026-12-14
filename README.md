# spacesync_booking

智慧空間預約管理系統（Vue 3 + Bootstrap 5 + Google Apps Script）。

## 前端開發與建置

```bash
cd frontend
npm install
npm run dev
npm run build
```

## GitHub Pages 部署

已設定 `.github/workflows/deploy.yml`：推送至 `main` 分支後會自動建置 `frontend/dist` 並部署至 GitHub Pages。
請至 GitHub Repository **Settings → Pages → Source** 選擇 **GitHub Actions**。
（若有設定 `VITE_GAS_API_URL`，請加至 **Settings → Secrets and variables → Actions → Variables**）。
