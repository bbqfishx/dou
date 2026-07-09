(function () {
    const prizeTonePalette = [
        "#f0c27b", "#ef8bb6", "#8580c4", "#9db7e8",
        "#93cfc6", "#bca38f", "#b6cfaa", "#d798c4"
    ];
    const prizeSettingsStorageKey = "shared-lottery-prize-settings-v1";
    const sfxVolumeStorageKey = "shared-lottery-sfx-volume-v1";

    setupPageInteractionGuards();

    function setupPageInteractionGuards() {
        document.addEventListener("selectstart", preventPageDefault, true);
        document.addEventListener("dragstart", preventPageDefault, true);
    }

    function preventPageDefault(event) {
        event.preventDefault();
    }

    function createWorkspace(options = {}) {
        const settingsHost = document.querySelector(options.settingsSelector || "[data-common-region='settings']");
        const inventoryHost = document.querySelector(options.inventorySelector || "[data-common-region='inventory']");
        const callbacks = new Set();
        const audio = createSynthAudioManager();

        let areSettingsLocked = false;
        let nextPrizeId = 1;
        let drawRecordSerial = 1;
        const drawHistoryRecords = [];
        const prizeInventory = new Map();
        const nodes = {};

        renderCommonPanels();
        setupPrizeSettings();
        setupSettingsLock();
        setupAudioControls();
        setupDrawHistoryCopy();
        syncPrizeInventoryFromSettings();

        function renderCommonPanels() {
            if (settingsHost) {
                settingsHost.innerHTML = `
                    <section class="settings-panel" aria-labelledby="settingsTitle">
                        <div class="settings-header">
                            <div>
                                <h1 class="settings-title" id="settingsTitle">獎項設定</h1>
                            </div>
                            <span class="settings-count" id="settingsCount">3 項 / 6 個</span>
                        </div>

                        <div class="settings-table-head" aria-hidden="true">
                            <span>賞別</span>
                            <span>獎項</span>
                            <span>初始數量</span>
                            <span></span>
                        </div>

                        <div class="prize-settings-list" id="prizeSettingsList"></div>

                        <div class="settings-footer">
                            <button class="settings-lock-button" type="button" id="settingsLockBtn" aria-label="鎖定獎項設定" aria-pressed="false" title="鎖定獎項設定">
                                <span class="settings-lock-icon" aria-hidden="true">
                                    <span class="settings-lock-shackle"></span>
                                    <span class="settings-lock-body"></span>
                                </span>
                                <span class="sr-only" id="settingsLockText">鎖定獎項設定</span>
                            </button>

                            <div class="settings-audio-control">
                                <label class="settings-audio-label" for="sfxVolumeRange">
                                    <span class="settings-audio-icon" aria-hidden="true">
                                        <span class="settings-audio-speaker-body"></span>
                                        <span class="settings-audio-speaker-cone"></span>
                                        <span class="settings-audio-speaker-wave"></span>
                                    </span>
                                    <span class="sr-only">音效</span>
                                </label>
                                <input class="settings-audio-range" id="sfxVolumeRange" type="range" min="0" max="100" step="1" value="42" aria-label="音效音量" />
                                <span class="settings-audio-value" id="sfxVolumeValue">42%</span>
                            </div>

                            <div class="settings-actions">
                                <button class="settings-action settings-action-primary" type="button" id="addPrizeBtn">新增獎項</button>
                            </div>
                        </div>
                    </section>
                `;
            }

            if (inventoryHost) {
                inventoryHost.innerHTML = `
                    <section class="inventory-panel" aria-label="獎品清單">
                        <div class="participant-field">
                            <label class="participant-label" for="twitchIdInput">請輸入抽獎者圖奇ID</label>
                            <input class="participant-input" id="twitchIdInput" type="text" autocomplete="off" placeholder="請輸入圖奇ID" />
                        </div>

                        <div class="inventory-prize-list" id="prizeInventoryList" aria-live="polite"></div>

                        <div class="draw-history">
                            <div class="draw-history-toolbar">
                                <span class="draw-history-title">抽獎紀錄</span>
                                <button class="draw-history-copy" id="copyDrawHistoryBtn" type="button" disabled>複製表格</button>
                            </div>
                            <div class="draw-history-scroll">
                                <table class="draw-history-table" aria-label="抽獎紀錄">
                                    <thead>
                                        <tr>
                                            <th scope="col">序號</th>
                                            <th scope="col">獎品</th>
                                            <th scope="col">ID</th>
                                        </tr>
                                    </thead>
                                    <tbody id="drawHistoryTableBody"></tbody>
                                </table>
                            </div>
                        </div>
                    </section>
                `;
            }

            Object.assign(nodes, {
                settingsPanel: document.querySelector(".settings-panel"),
                prizeSettingsList: document.getElementById("prizeSettingsList"),
                addPrizeButton: document.getElementById("addPrizeBtn"),
                settingsLockButton: document.getElementById("settingsLockBtn"),
                settingsLockText: document.getElementById("settingsLockText"),
                settingsCount: document.getElementById("settingsCount"),
                sfxVolumeRange: document.getElementById("sfxVolumeRange"),
                sfxVolumeValue: document.getElementById("sfxVolumeValue"),
                twitchIdInput: document.getElementById("twitchIdInput"),
                prizeInventoryList: document.getElementById("prizeInventoryList"),
                drawHistoryTableBody: document.getElementById("drawHistoryTableBody"),
                copyDrawHistoryButton: document.getElementById("copyDrawHistoryBtn")
            });
        }

        function setupPrizeSettings() {
            if (!nodes.prizeSettingsList || !nodes.addPrizeButton) {
                return;
            }

            restoreSavedPrizeSettings();

            if (!nodes.prizeSettingsList.children.length) {
                getDefaultPrizeSettings().forEach((item, index) => {
                    nodes.prizeSettingsList.appendChild(createPrizeSettingRow(index, item));
                });
            }

            relabelPrizeSettings();

            nodes.addPrizeButton.addEventListener("click", () => {
                if (areSettingsLocked) {
                    return;
                }

                audio.unlock();
                audio.play("ui-click");
                const row = createPrizeSettingRow(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]").length);
                nodes.prizeSettingsList.appendChild(row);
                relabelPrizeSettings();
                savePrizeSettings();
                notifyChange("settings");
                row.querySelector("[data-prize-name]")?.focus();
            });

            nodes.prizeSettingsList.addEventListener("click", (event) => {
                const removeButton = event.target.closest("[data-remove-prize]");

                if (!removeButton || areSettingsLocked) {
                    return;
                }

                const rows = Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]"));

                if (rows.length <= 1) {
                    return;
                }

                audio.unlock();
                audio.play("ui-click", { volume: 0.7 });
                removeButton.closest("[data-prize-row]")?.remove();
                relabelPrizeSettings();
                savePrizeSettings();
                notifyChange("settings");
            });

            nodes.prizeSettingsList.addEventListener("input", (event) => {
                if (areSettingsLocked || !event.target.matches("[data-prize-name], [data-prize-quantity]")) {
                    return;
                }

                if (event.target.matches("[data-prize-quantity]")) {
                    event.target.value = String(normalizePrizeQuantity(event.target.value));
                }

                updateSettingsCount();
                syncPrizeInventoryFromSettings();
                savePrizeSettings();
                notifyChange("settings");
            });
        }

        function createPrizeSettingRow(index, data = {}) {
            const row = document.createElement("div");
            const rank = prizeRankLabel(index);
            const name = typeof data.name === "string" ? data.name : defaultPrizeName(index);
            const quantity = normalizePrizeQuantity(data.quantity ?? 1);
            const rankNode = document.createElement("span");
            const nameInput = document.createElement("input");
            const quantityInput = document.createElement("input");
            const removeButton = document.createElement("button");

            row.className = "prize-setting-row";
            row.setAttribute("data-prize-row", "");

            rankNode.className = "prize-rank";
            rankNode.setAttribute("data-prize-rank", "");
            rankNode.textContent = rank;

            nameInput.className = "prize-input";
            nameInput.type = "text";
            nameInput.value = name;
            nameInput.setAttribute("data-prize-name", "");
            nameInput.setAttribute("aria-label", `${rank}獎項`);

            quantityInput.className = "prize-input prize-quantity";
            quantityInput.type = "number";
            quantityInput.value = String(quantity);
            quantityInput.min = "0";
            quantityInput.max = "999";
            quantityInput.step = "1";
            quantityInput.setAttribute("data-prize-quantity", "");
            quantityInput.setAttribute("aria-label", `${rank}初始數量`);

            removeButton.className = "prize-remove-button";
            removeButton.type = "button";
            removeButton.setAttribute("data-remove-prize", "");
            removeButton.setAttribute("aria-label", `移除${rank}`);
            removeButton.innerHTML = "&times;";

            row.append(rankNode, nameInput, quantityInput, removeButton);
            return row;
        }

        function restoreSavedPrizeSettings() {
            const savedSettings = loadPrizeSettings();

            if (!savedSettings || savedSettings.length < 1 || !nodes.prizeSettingsList) {
                return;
            }

            const fragment = document.createDocumentFragment();
            savedSettings.forEach((item, index) => {
                fragment.appendChild(createPrizeSettingRow(index, item));
            });
            nodes.prizeSettingsList.replaceChildren(fragment);
        }

        function getDefaultPrizeSettings() {
            return [
                { name: "A賞品項", quantity: 1 },
                { name: "B賞品項", quantity: 2 },
                { name: "C賞品項", quantity: 3 }
            ];
        }

        function loadPrizeSettings() {
            try {
                const rawValue = window.localStorage?.getItem(prizeSettingsStorageKey);

                if (!rawValue) {
                    return null;
                }

                const parsed = JSON.parse(rawValue);
                const savedPrizes = Array.isArray(parsed?.prizes) ? parsed.prizes : [];
                const normalizedPrizes = savedPrizes.map((item) => ({
                    name: typeof item?.name === "string" ? item.name : "",
                    quantity: normalizePrizeQuantity(item?.quantity)
                }));

                return normalizedPrizes.length > 0 ? normalizedPrizes : null;
            } catch {
                return null;
            }
        }

        function savePrizeSettings() {
            if (!nodes.prizeSettingsList) {
                return;
            }

            const rows = Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]"));
            const prizesToSave = rows.map((row) => ({
                name: row.querySelector("[data-prize-name]")?.value || "",
                quantity: normalizePrizeQuantity(row.querySelector("[data-prize-quantity]")?.value)
            }));

            try {
                window.localStorage?.setItem(prizeSettingsStorageKey, JSON.stringify({
                    version: 1,
                    prizes: prizesToSave
                }));
            } catch {
                // The page should keep working when localStorage is unavailable.
            }
        }

        function setupSettingsLock() {
            if (!nodes.settingsLockButton) {
                return;
            }

            nodes.settingsLockButton.addEventListener("click", () => {
                audio.unlock();
                audio.play("lock-toggle");
                setSettingsLocked(!areSettingsLocked);
            });

            setSettingsLocked(false);
        }

        function setSettingsLocked(locked) {
            areSettingsLocked = Boolean(locked);
            nodes.settingsPanel?.classList.toggle("is-settings-locked", areSettingsLocked);

            const label = areSettingsLocked ? "解鎖獎項設定" : "鎖定獎項設定";

            if (nodes.settingsLockButton) {
                nodes.settingsLockButton.setAttribute("aria-label", label);
                nodes.settingsLockButton.setAttribute("aria-pressed", String(areSettingsLocked));
                nodes.settingsLockButton.setAttribute("title", label);
            }

            if (nodes.settingsLockText) {
                nodes.settingsLockText.textContent = label;
            }

            if (nodes.addPrizeButton) {
                nodes.addPrizeButton.disabled = areSettingsLocked;
            }

            updatePrizeSettingDisabledState();
        }

        function updatePrizeSettingDisabledState() {
            if (!nodes.prizeSettingsList) {
                return;
            }

            const rows = Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]"));

            rows.forEach((row) => {
                row.querySelectorAll("[data-prize-name], [data-prize-quantity]").forEach((input) => {
                    input.disabled = areSettingsLocked;
                });

                const removeButton = row.querySelector("[data-remove-prize]");

                if (removeButton) {
                    removeButton.disabled = areSettingsLocked || rows.length <= 1;
                }
            });
        }

        function setupAudioControls() {
            if (!nodes.sfxVolumeRange) {
                return;
            }

            const savedVolume = loadSfxVolume();
            const initialVolume = savedVolume === null ? 0.42 : savedVolume;

            audio.setVolume(initialVolume);
            nodes.sfxVolumeRange.value = String(Math.round(audio.getVolume() * 100));
            updateVolumeDisplay(audio.getVolume());

            nodes.sfxVolumeRange.addEventListener("input", () => {
                audio.setVolume(getVolumeFromRange());
                updateVolumeDisplay(audio.getVolume());
            });

            nodes.sfxVolumeRange.addEventListener("change", () => {
                audio.unlock();
                audio.setVolume(getVolumeFromRange());
                updateVolumeDisplay(audio.getVolume());
                saveSfxVolume(audio.getVolume());
                audio.play("ui-click", { volume: 0.55 });
            });
        }

        function getVolumeFromRange() {
            const value = Number.parseInt(nodes.sfxVolumeRange.value, 10);
            const percentage = Number.isFinite(value) ? Math.max(0, Math.min(value, 100)) : 42;

            return percentage / 100;
        }

        function updateVolumeDisplay(volume) {
            const percentage = Math.round(normalizeAudioVolume(volume) * 100);

            nodes.sfxVolumeRange.value = String(percentage);
            nodes.sfxVolumeRange.style.setProperty("--volume-level", `${percentage}%`);
            nodes.sfxVolumeRange.setAttribute("aria-valuetext", `${percentage}%`);

            if (nodes.sfxVolumeValue) {
                nodes.sfxVolumeValue.textContent = `${percentage}%`;
            }
        }

        function loadSfxVolume() {
            try {
                const rawValue = window.localStorage?.getItem(sfxVolumeStorageKey);

                if (rawValue === null || rawValue === undefined) {
                    return null;
                }

                return normalizeAudioVolume(rawValue);
            } catch {
                return null;
            }
        }

        function saveSfxVolume(value) {
            try {
                window.localStorage?.setItem(sfxVolumeStorageKey, String(normalizeAudioVolume(value)));
            } catch {
                // Audio remains usable without persistence.
            }
        }

        function relabelPrizeSettings() {
            if (!nodes.prizeSettingsList) {
                return;
            }

            const rows = Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]"));

            rows.forEach((row, index) => {
                const rank = prizeRankLabel(index);
                const defaultName = defaultPrizeName(index);
                const tone = getPrizeTone(index, row);
                const rankNode = row.querySelector("[data-prize-rank]");
                const nameInput = row.querySelector("[data-prize-name]");
                const quantityInput = row.querySelector("[data-prize-quantity]");
                const removeButton = row.querySelector("[data-remove-prize]");

                ensurePrizeRowId(row);
                row.style.setProperty("--rank-tone", tone);

                if (rankNode) {
                    rankNode.textContent = rank;
                }

                if (nameInput) {
                    if (isGeneratedPrizeName(nameInput.value.trim())) {
                        nameInput.value = defaultName;
                    }

                    nameInput.setAttribute("aria-label", `${rank}獎項`);
                }

                if (quantityInput) {
                    quantityInput.value = String(normalizePrizeQuantity(quantityInput.value));
                    quantityInput.setAttribute("aria-label", `${rank}初始數量`);
                    quantityInput.min = "0";
                    quantityInput.max = "999";
                }

                if (removeButton) {
                    removeButton.setAttribute("aria-label", `移除${rank}`);
                    removeButton.disabled = areSettingsLocked || rows.length <= 1;
                }
            });

            updateSettingsCount(rows);
            syncPrizeInventoryFromSettings();
            updatePrizeSettingDisabledState();
        }

        function ensurePrizeRowId(row) {
            if (!row.dataset.prizeId) {
                row.dataset.prizeId = `prize-${nextPrizeId}`;
                nextPrizeId += 1;
            }

            return row.dataset.prizeId;
        }

        function updateSettingsCount(rows) {
            if (!nodes.settingsCount || !nodes.prizeSettingsList) {
                return;
            }

            const activeRows = rows || Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]"));
            const totalQuantity = activeRows.reduce((total, row) => {
                const quantity = normalizePrizeQuantity(row.querySelector("[data-prize-quantity]")?.value);

                return total + quantity;
            }, 0);

            nodes.settingsCount.textContent = `${activeRows.length} 項 / ${totalQuantity} 個`;
        }

        function getConfiguredPrizeRows() {
            if (!nodes.prizeSettingsList) {
                return [];
            }

            return Array.from(nodes.prizeSettingsList.querySelectorAll("[data-prize-row]")).map((row, index) => {
                const rank = prizeRankLabel(index);
                const name = row.querySelector("[data-prize-name]")?.value.trim() || "";
                const quantity = normalizePrizeQuantity(row.querySelector("[data-prize-quantity]")?.value);

                return {
                    id: ensurePrizeRowId(row),
                    row,
                    rowIndex: index,
                    name,
                    quantity,
                    rarity: rank,
                    symbol: rank.replace("賞", ""),
                    tone: getPrizeTone(index, row)
                };
            });
        }

        function syncPrizeInventoryFromSettings() {
            const configuredRows = getConfiguredPrizeRows();
            const activePrizeIds = new Set(configuredRows.map((item) => item.id));

            Array.from(prizeInventory.keys()).forEach((prizeId) => {
                if (!activePrizeIds.has(prizeId)) {
                    prizeInventory.delete(prizeId);
                }
            });

            configuredRows.forEach((item) => {
                const existing = prizeInventory.get(item.id);
                const remainingQuantity = existing && existing.configuredQuantity === item.quantity
                    ? Math.min(existing.remainingQuantity, item.quantity)
                    : item.quantity;

                prizeInventory.set(item.id, {
                    ...item,
                    configuredQuantity: item.quantity,
                    remainingQuantity: Math.max(0, remainingQuantity)
                });
            });

            renderPrizeInventoryList();
        }

        function getPrizeInventoryRows() {
            return getConfiguredPrizeRows()
                .map((item) => prizeInventory.get(item.id))
                .filter(Boolean);
        }

        function renderPrizeInventoryList() {
            if (!nodes.prizeInventoryList) {
                return;
            }

            const fragment = document.createDocumentFragment();

            getPrizeInventoryRows().forEach((item) => {
                const card = document.createElement("article");
                const detail = document.createElement("div");
                const rank = document.createElement("span");
                const name = document.createElement("div");
                const remaining = document.createElement("div");
                const remainingLabel = document.createElement("span");
                const remainingValue = document.createElement("strong");
                const remainingUnit = document.createElement("span");

                card.className = "inventory-prize-card";
                card.style.setProperty("--inventory-tone", item.tone);
                card.dataset.prizeId = item.id;

                if (item.remainingQuantity < 1) {
                    card.classList.add("is-empty");
                }

                detail.className = "inventory-prize-detail";
                rank.className = "inventory-rank";
                rank.textContent = item.rarity;
                name.className = "inventory-name";
                name.textContent = item.name || "未命名獎項";

                remaining.className = "inventory-remaining";
                remainingLabel.className = "inventory-remaining-label";
                remainingLabel.textContent = "剩餘";
                remainingValue.className = "inventory-remaining-value";
                remainingValue.textContent = item.remainingQuantity;
                remainingUnit.className = "inventory-remaining-unit";
                remainingUnit.textContent = "件";

                detail.append(rank, name);
                remaining.append(remainingLabel, remainingValue, remainingUnit);
                card.append(detail, remaining);
                fragment.appendChild(card);
            });

            nodes.prizeInventoryList.replaceChildren(fragment);
        }

        function pickPrizes(count) {
            const workingRows = getPrizeInventoryRows()
                .filter((item) => item.name && item.remainingQuantity > 0)
                .map((item) => ({ ...item, drawWeight: item.remainingQuantity }));
            const requestedCount = Math.max(0, Math.min(normalizePrizeQuantity(count), getTotalPrizeQuantity()));
            const selected = [];

            for (let drawIndex = 0; drawIndex < requestedCount; drawIndex += 1) {
                const totalWeight = workingRows.reduce((total, item) => total + item.drawWeight, 0);

                if (totalWeight < 1) {
                    break;
                }

                let ticket = Math.floor(Math.random() * totalWeight);
                const selectedRow = workingRows.find((item) => {
                    ticket -= item.drawWeight;
                    return ticket < 0;
                });

                if (!selectedRow) {
                    break;
                }

                selected.push(toPublicPrize(selectedRow));
                selectedRow.drawWeight = Math.max(0, selectedRow.drawWeight - 1);
            }

            return selected;
        }

        function consumePrizes(items) {
            const consumedByPrize = new Map();

            items.forEach((item) => {
                if (!item?.id) {
                    return;
                }

                consumedByPrize.set(item.id, (consumedByPrize.get(item.id) || 0) + 1);
            });

            consumedByPrize.forEach((amount, prizeId) => {
                const item = prizeInventory.get(prizeId);

                if (item) {
                    item.remainingQuantity = Math.max(0, item.remainingQuantity - amount);
                }
            });

            renderPrizeInventoryList();
            notifyChange("inventory");
        }

        function drawPrizes(count = 1, drawOptions = {}) {
            const participantId = typeof drawOptions.participantId === "string" && drawOptions.participantId.trim()
                ? drawOptions.participantId.trim()
                : getParticipantId();

            if (!participantId) {
                nodes.twitchIdInput?.focus();
                return {
                    ok: false,
                    reason: "missing-participant",
                    prizes: []
                };
            }

            const selectedPrizes = pickPrizes(count);

            if (selectedPrizes.length < 1) {
                return {
                    ok: false,
                    reason: "empty-prize-pool",
                    prizes: []
                };
            }

            setSettingsLocked(true);
            consumePrizes(selectedPrizes);
            addHistory(selectedPrizes, participantId);

            return {
                ok: true,
                participantId,
                prizes: selectedPrizes,
                remaining: getTotalPrizeQuantity()
            };
        }

        function getTotalPrizeQuantity() {
            return getPrizeInventoryRows().reduce((total, item) => total + (item.name ? item.remainingQuantity : 0), 0);
        }

        function setupDrawHistoryCopy() {
            updateCopyHistoryButtonState();

            if (!nodes.copyDrawHistoryButton) {
                return;
            }

            nodes.copyDrawHistoryButton.addEventListener("click", () => {
                audio.unlock();
                audio.play("ui-click", { volume: 0.62 });
                copyDrawHistoryTable();
            });
        }

        function addHistory(items, participantId = getParticipantId()) {
            const normalizedParticipantId = participantId.trim();

            if (!normalizedParticipantId || !Array.isArray(items) || items.length < 1) {
                return [];
            }

            const drawTime = formatDrawTime(new Date());
            const createdRecords = [];

            items.forEach((item) => {
                const record = {
                    serial: drawRecordSerial,
                    rarity: item.rarity,
                    prizeName: item.name,
                    tone: item.tone,
                    participantId: normalizedParticipantId,
                    drawTime
                };

                drawHistoryRecords.unshift(record);
                createdRecords.push(record);

                if (nodes.drawHistoryTableBody) {
                    nodes.drawHistoryTableBody.prepend(createDrawHistoryRow(record));
                }

                drawRecordSerial += 1;
            });

            updateCopyHistoryButtonState();
            notifyChange("history");
            return createdRecords;
        }

        function createDrawHistoryRow(record) {
            const row = document.createElement("tr");
            const serialCell = document.createElement("td");
            const prizeCell = document.createElement("td");
            const rarityNode = document.createElement("span");
            const prizeNameNode = document.createElement("span");
            const idCell = document.createElement("td");

            serialCell.textContent = String(record.serial);
            prizeCell.className = "draw-history-prize";
            prizeCell.style.setProperty("--history-tone", record.tone);
            rarityNode.className = "draw-history-rarity";
            rarityNode.textContent = record.rarity;
            prizeNameNode.className = "draw-history-prize-name";
            prizeNameNode.textContent = record.prizeName;
            prizeCell.append(rarityNode, prizeNameNode);
            idCell.textContent = record.participantId;
            row.append(serialCell, prizeCell, idCell);

            return row;
        }

        async function copyDrawHistoryTable() {
            if (drawHistoryRecords.length < 1 || !nodes.copyDrawHistoryButton) {
                return;
            }

            const originalText = nodes.copyDrawHistoryButton.textContent;
            const rows = [
                ["序號", "賞別", "獎品", "ID", "時間"],
                ...drawHistoryRecords.map((record) => [
                    record.serial,
                    record.rarity,
                    record.prizeName,
                    record.participantId,
                    record.drawTime
                ])
            ];
            const text = rows
                .map((row) => row.map(formatTableCopyCell).join("\t"))
                .join("\n");

            try {
                await copyTextToClipboard(text);
                nodes.copyDrawHistoryButton.textContent = "已複製";
            } catch {
                nodes.copyDrawHistoryButton.textContent = "複製失敗";
            } finally {
                window.setTimeout(() => {
                    nodes.copyDrawHistoryButton.textContent = originalText || "複製表格";
                }, 1200);
            }
        }

        function updateCopyHistoryButtonState() {
            if (nodes.copyDrawHistoryButton) {
                nodes.copyDrawHistoryButton.disabled = drawHistoryRecords.length < 1;
            }
        }

        function getParticipantId() {
            return nodes.twitchIdInput?.value.trim() || "";
        }

        if (nodes.twitchIdInput) {
            nodes.twitchIdInput.addEventListener("input", () => {
                notifyChange("participant");
            });
        }

        function onChange(callback) {
            if (typeof callback === "function") {
                callbacks.add(callback);
            }

            return () => callbacks.delete(callback);
        }

        function notifyChange(reason) {
            callbacks.forEach((callback) => {
                callback({
                    reason,
                    totalRemaining: getTotalPrizeQuantity(),
                    participantId: getParticipantId()
                });
            });
        }

        return {
            audio,
            nodes,
            onChange,
            pickPrizes,
            consumePrizes,
            drawPrizes,
            addHistory,
            setSettingsLocked,
            getParticipantId,
            getPrizes: () => getPrizeInventoryRows().map(toPublicPrize),
            getTotalRemaining: getTotalPrizeQuantity,
            sync: () => {
                syncPrizeInventoryFromSettings();
                notifyChange("sync");
            }
        };
    }

    function normalizeAudioVolume(value) {
        const volume = Number.parseFloat(value);

        return Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.42;
    }

    function normalizePrizeQuantity(value) {
        const quantity = Number.parseInt(value, 10);

        return Number.isFinite(quantity) ? Math.max(0, Math.min(quantity, 999)) : 0;
    }

    function prizeRankLabel(index) {
        let value = index;
        let label = "";

        do {
            label = String.fromCharCode(65 + (value % 26)) + label;
            value = Math.floor(value / 26) - 1;
        } while (value >= 0);

        return `${label}賞`;
    }

    function defaultPrizeName(index) {
        return `${prizeRankLabel(index)}品項`;
    }

    function isGeneratedPrizeName(value) {
        return /^[A-Z]+賞品項$/.test(value);
    }

    function getPrizeTone(index, row) {
        const tone = prizeTonePalette[index % prizeTonePalette.length];

        if (row) {
            row.dataset.prizeTone = tone;
        }

        return tone;
    }

    function toPublicPrize(item) {
        return {
            id: item.id,
            name: item.name,
            rarity: item.rarity,
            symbol: item.symbol,
            tone: item.tone,
            rowIndex: item.rowIndex,
            configuredQuantity: item.configuredQuantity,
            remainingQuantity: item.remainingQuantity
        };
    }

    function shuffleArray(items) {
        const shuffled = [...items];

        for (let index = shuffled.length - 1; index > 0; index -= 1) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
        }

        return shuffled;
    }

    function formatTableCopyCell(value) {
        return String(value ?? "").replace(/[\t\r\n]+/g, " ").trim();
    }

    async function copyTextToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }

        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.setAttribute("readonly", "");
        textArea.style.position = "fixed";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.select();

        try {
            const copied = document.execCommand("copy");

            if (!copied) {
                throw new Error("Copy command failed");
            }
        } finally {
            textArea.remove();
        }
    }

    function formatDrawTime(date) {
        const pad = (value) => String(value).padStart(2, "0");

        return [
            `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`,
            `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
        ].join(" ");
    }

    function createSynthAudioManager() {
        const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
        let context = null;
        let masterGain = null;
        let noiseBuffer = null;
        let masterVolume = 0.42;
        const activeLoops = new Map();

        function getContext() {
            if (!AudioContextConstructor) {
                return null;
            }

            if (!context) {
                context = new AudioContextConstructor();
                masterGain = context.createGain();
                masterGain.gain.value = masterVolume;
                masterGain.connect(context.destination);
            }

            return context;
        }

        function unlock() {
            const ctx = getContext();

            if (ctx?.state === "suspended") {
                ctx.resume().catch(() => {});
            }
        }

        function play(name, options = {}) {
            unlock();

            const players = {
                "ui-click": playUiClick,
                "lock-toggle": playLockToggle,
                "draw-start": playDrawStart,
                "capsule-drop": playCapsuleDrop,
                "capsule-open": playCapsuleOpen,
                "deck-summon": playDeckSummon,
                "card-deal": playCardDeal,
                "card-select": playCardSelect,
                "card-flip": playCardFlip,
                "card-return": playCardReturn,
                "card-destroy": playCardDestroy,
                "deck-shuffle": playDeckShuffle,
                burst: playBurst,
                reward: playReward,
                error: playError
            };

            players[name]?.(options);
        }

        function setVolume(value) {
            const normalized = Number(value);

            if (!Number.isFinite(normalized)) {
                return;
            }

            masterVolume = Math.max(0, Math.min(1, normalized));

            if (!context || !masterGain) {
                return;
            }

            const now = context.currentTime;
            masterGain.gain.cancelScheduledValues(now);
            masterGain.gain.setTargetAtTime(masterVolume, now, 0.02);
        }

        function getVolume() {
            return masterVolume;
        }

        function playTone({ frequency, type = "sine", duration = 0.12, volume = 0.12, start = 0, attack = 0.006, release = 0.04, slideTo = null, detune = 0 }) {
            const ctx = getContext();

            if (!ctx || !masterGain) {
                return;
            }

            const startTime = ctx.currentTime + start;
            const endTime = startTime + duration;
            const oscillator = ctx.createOscillator();
            const gain = ctx.createGain();

            oscillator.type = type;
            oscillator.frequency.setValueAtTime(frequency, startTime);
            oscillator.detune.setValueAtTime(detune, startTime);

            if (slideTo) {
                oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), endTime);
            }

            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.linearRampToValueAtTime(volume, startTime + attack);
            gain.gain.exponentialRampToValueAtTime(0.0001, endTime + release);

            oscillator.connect(gain);
            gain.connect(masterGain);
            oscillator.start(startTime);
            oscillator.stop(endTime + release + 0.03);
        }

        function playNoise({ duration = 0.14, volume = 0.08, start = 0, filterType = "lowpass", frequency = 900, endFrequency = null }) {
            const ctx = getContext();

            if (!ctx || !masterGain) {
                return;
            }

            const startTime = ctx.currentTime + start;
            const endTime = startTime + duration;
            const source = ctx.createBufferSource();
            const filter = ctx.createBiquadFilter();
            const gain = ctx.createGain();

            source.buffer = getNoiseBuffer(ctx);
            filter.type = filterType;
            filter.frequency.setValueAtTime(frequency, startTime);

            if (endFrequency) {
                filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), endTime);
            }

            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
            gain.gain.exponentialRampToValueAtTime(0.0001, endTime + 0.04);

            source.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);
            source.start(startTime);
            source.stop(endTime + 0.06);
        }

        function getNoiseBuffer(ctx) {
            if (noiseBuffer) {
                return noiseBuffer;
            }

            const length = ctx.sampleRate;
            noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
            const data = noiseBuffer.getChannelData(0);

            for (let index = 0; index < length; index += 1) {
                data[index] = Math.random() * 2 - 1;
            }

            return noiseBuffer;
        }

        function playUiClick(options = {}) {
            const volume = 0.075 * (options.volume ?? 1);
            playTone({ frequency: 760, type: "triangle", duration: 0.035, volume });
            playTone({ frequency: 1140, type: "sine", duration: 0.04, volume: volume * 0.72, start: 0.026 });
        }

        function playLockToggle() {
            playTone({ frequency: 420, type: "triangle", duration: 0.06, volume: 0.075, slideTo: 620 });
            playTone({ frequency: 830, type: "sine", duration: 0.045, volume: 0.055, start: 0.055 });
        }

        function playDrawStart() {
            playTone({ frequency: 240, type: "triangle", duration: 0.12, volume: 0.055, slideTo: 380 });
            playTone({ frequency: 620, type: "sine", duration: 0.075, volume: 0.06, start: 0.08 });
            playNoise({ duration: 0.1, volume: 0.018, filterType: "bandpass", frequency: 980, endFrequency: 1480 });
        }

        function playCapsuleDrop(options = {}) {
            const rate = options.rate ?? 1;
            const volume = (options.volume ?? 1) * 0.085;
            playTone({ frequency: 260 * rate, type: "triangle", duration: 0.12, volume, slideTo: 120 * rate });
            playNoise({ duration: 0.08, volume: volume * 0.52, filterType: "lowpass", frequency: 520, endFrequency: 180 });
        }

        function playCapsuleOpen(options = {}) {
            const volume = (options.volume ?? 1) * 0.09;
            playNoise({ duration: 0.11, volume: volume * 0.72, filterType: "highpass", frequency: 900, endFrequency: 1600 });
            playTone({ frequency: 520, type: "triangle", duration: 0.09, volume, slideTo: 920 });
            playTone({ frequency: 1080, type: "sine", duration: 0.06, volume: volume * 0.62, start: 0.055 });
        }

        function playDeckSummon() {
            playNoise({ duration: 0.28, volume: 0.028, filterType: "bandpass", frequency: 620, endFrequency: 2100 });
            playTone({ frequency: 196, type: "triangle", duration: 0.18, volume: 0.052, slideTo: 392 });
            [523, 659, 784].forEach((frequency, index) => {
                playTone({ frequency, type: "sine", duration: 0.15, volume: 0.045, start: 0.05 + index * 0.055 });
            });
        }

        function playCardDeal(options = {}) {
            const index = Number.isFinite(options.index) ? options.index : 0;
            const rate = 1 + index * 0.035;
            playNoise({ duration: 0.055, volume: 0.026, filterType: "highpass", frequency: 1800 * rate, endFrequency: 850 * rate });
            playTone({ frequency: 360 * rate, type: "triangle", duration: 0.055, volume: 0.038, slideTo: 250 * rate });
        }

        function playCardSelect() {
            playTone({ frequency: 622, type: "sine", duration: 0.08, volume: 0.06 });
            playTone({ frequency: 932, type: "triangle", duration: 0.11, volume: 0.045, start: 0.045, slideTo: 1244 });
            playNoise({ duration: 0.08, volume: 0.018, start: 0.02, filterType: "bandpass", frequency: 1800, endFrequency: 2600 });
        }

        function playCardFlip(options = {}) {
            const index = Number.isFinite(options.index) ? options.index : 0;
            const start = index * 0.012;
            playNoise({ duration: 0.07, volume: 0.025, start, filterType: "highpass", frequency: 1300, endFrequency: 2600 });
            playTone({ frequency: 540 + index * 22, type: "triangle", duration: 0.06, volume: 0.032, start: start + 0.018, slideTo: 880 + index * 30 });
        }

        function playCardReturn() {
            playNoise({ duration: 0.16, volume: 0.036, filterType: "bandpass", frequency: 1400, endFrequency: 520 });
            playTone({ frequency: 420, type: "triangle", duration: 0.13, volume: 0.04, slideTo: 210 });
        }

        function playCardDestroy() {
            playNoise({ duration: 0.24, volume: 0.062, filterType: "bandpass", frequency: 1100, endFrequency: 3400 });
            playTone({ frequency: 1046, type: "sine", duration: 0.12, volume: 0.07, slideTo: 2093 });
            playTone({ frequency: 1568, type: "triangle", duration: 0.16, volume: 0.052, start: 0.045, slideTo: 392 });
        }

        function playDeckShuffle() {
            [0, 0.07, 0.14, 0.22].forEach((start, index) => {
                playNoise({ duration: 0.055, volume: 0.028, start, filterType: "highpass", frequency: 1500 + index * 180, endFrequency: 780 });
                playTone({ frequency: 260 + index * 28, type: "triangle", duration: 0.05, volume: 0.024, start: start + 0.012, slideTo: 190 + index * 20 });
            });
            playTone({ frequency: 784, type: "sine", duration: 0.1, volume: 0.035, start: 0.29 });
        }

        function playBurst(options = {}) {
            const volume = options.volume ?? 1;
            playNoise({ duration: 0.22, volume: 0.07 * volume, filterType: "bandpass", frequency: 900, endFrequency: 2400 });
            playTone({ frequency: 720, type: "sine", duration: 0.22, volume: 0.08 * volume, slideTo: 1440 });
            playTone({ frequency: 1080, type: "triangle", duration: 0.18, volume: 0.055 * volume, start: 0.04, slideTo: 1720 });
        }

        function playReward(options = {}) {
            const volume = options.volume ?? 1;
            [659, 880, 1175, 1568].forEach((frequency, index) => {
                playTone({
                    frequency,
                    type: "sine",
                    duration: 0.15,
                    volume: 0.05 * volume,
                    start: index * 0.065
                });
            });
            playNoise({ duration: 0.22, volume: 0.022 * volume, start: 0.08, filterType: "highpass", frequency: 2200, endFrequency: 3800 });
        }

        function playError() {
            playTone({ frequency: 220, type: "triangle", duration: 0.1, volume: 0.075, slideTo: 150 });
            playTone({ frequency: 150, type: "triangle", duration: 0.12, volume: 0.062, start: 0.09, slideTo: 120 });
        }

        function startLoop(name) {
            unlock();

            if (activeLoops.has(name)) {
                return;
            }

            const ctx = getContext();

            if (!ctx || !masterGain) {
                return;
            }

            const gain = ctx.createGain();
            const filter = ctx.createBiquadFilter();
            const oscillator = ctx.createOscillator();
            const subOscillator = ctx.createOscillator();
            const lfo = ctx.createOscillator();
            const lfoGain = ctx.createGain();
            const startTime = ctx.currentTime;

            oscillator.type = "triangle";
            oscillator.frequency.value = 164;
            subOscillator.type = "sine";
            subOscillator.frequency.value = 246;
            lfo.type = "sine";
            lfo.frequency.value = 10.5;
            lfoGain.gain.value = 0.006;
            filter.type = "lowpass";
            filter.frequency.value = 820;
            gain.gain.setValueAtTime(0.0001, startTime);
            gain.gain.linearRampToValueAtTime(0.018, startTime + 0.08);

            lfo.connect(lfoGain);
            lfoGain.connect(gain.gain);
            oscillator.connect(filter);
            subOscillator.connect(filter);
            filter.connect(gain);
            gain.connect(masterGain);
            oscillator.start(startTime);
            subOscillator.start(startTime);
            lfo.start(startTime);

            activeLoops.set(name, {
                gain,
                nodes: [oscillator, subOscillator, lfo]
            });
        }

        function stopLoop(name) {
            const ctx = getContext();
            const loop = activeLoops.get(name);

            if (!ctx || !loop) {
                return;
            }

            const stopTime = ctx.currentTime + 0.18;
            loop.gain.gain.cancelScheduledValues(ctx.currentTime);
            loop.gain.gain.setValueAtTime(Math.max(loop.gain.gain.value, 0.0001), ctx.currentTime);
            loop.gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);
            loop.nodes.forEach((node) => {
                node.stop(stopTime + 0.04);
            });
            activeLoops.delete(name);
        }

        return {
            unlock,
            play,
            setVolume,
            getVolume,
            startLoop,
            stopLoop
        };
    }

    window.LotteryCommon = {
        createWorkspace,
        shuffleArray
    };
})();
