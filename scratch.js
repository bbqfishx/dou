document.addEventListener("DOMContentLoaded", () => {
    const workspace = window.LotteryCommon.createWorkspace();
    const audio = workspace.audio;
    const scratchBoard = document.getElementById("scratchBoard");
    const scratchTicket = document.getElementById("scratchTicket");
    const scratchPrizeCanvas = document.getElementById("scratchPrizeCanvas");
    const scratchHintCanvas = document.getElementById("scratchHintCanvas");
    const scratchRemainingCount = document.getElementById("scratchRemainingCount");
    const scratchPrizeResult = document.getElementById("scratchPrizeResult");
    const scratchPrizeSymbol = document.getElementById("scratchPrizeSymbol");
    const scratchPrizeRarity = document.getElementById("scratchPrizeRarity");
    const scratchPrizeName = document.getElementById("scratchPrizeName");
    const scratchHintList = document.getElementById("scratchHintList");
    const scratchDrawButton = document.getElementById("scratchDrawButton");
    const scratchRevealButton = document.getElementById("scratchRevealButton");
    const scratchConfirmButton = document.getElementById("scratchConfirmButton");
    const scratchStatus = document.getElementById("scratchStatus");
    const scratchHintTargetCount = 3;
    const scratchRevealThreshold = 0.7;
    const fallbackPrizeTonePalette = [
        "#f0c27b", "#ef8bb6", "#8580c4", "#9db7e8",
        "#93cfc6", "#bca38f", "#b6cfaa", "#d798c4"
    ];
    const scratchAreas = {
        hint: {
            canvas: scratchHintCanvas,
            coverText: "提示區"
        },
        prize: {
            canvas: scratchPrizeCanvas,
            coverText: "兌獎區"
        }
    };

    let scratchPhase = "idle";
    let currentPrize = null;
    let currentParticipantId = "";
    let hintPrizes = [];
    let isPointerDown = false;
    let activeScratchArea = null;
    let lastScratchPoint = null;
    let scratchCheckTimer = 0;
    let scratchSoundAt = 0;
    let resizeTimer = 0;

    setupScratchGame();
    exposePrizeWorkspaceApi();
    renderIdleTicket();
    updateScratchUi();

    workspace.onChange(() => {
        if (scratchPhase === "idle") {
            updateScratchUi();
        }
    });

    function setupScratchGame() {
        if (!scratchBoard || !scratchTicket || !scratchPrizeCanvas || !scratchHintCanvas || !scratchHintList) {
            return;
        }

        scratchDrawButton?.addEventListener("click", beginScratchRound);
        scratchRevealButton?.addEventListener("click", revealScratchCard);
        scratchConfirmButton?.addEventListener("click", finishScratchRound);

        Object.keys(scratchAreas).forEach((area) => {
            const canvas = scratchAreas[area].canvas;

            canvas?.addEventListener("pointerdown", (event) => handleScratchStart(area, event));
            canvas?.addEventListener("pointermove", (event) => handleScratchMove(area, event));
            canvas?.addEventListener("pointerup", (event) => handleScratchEnd(area, event));
            canvas?.addEventListener("pointercancel", (event) => handleScratchEnd(area, event));
            canvas?.addEventListener("pointerleave", (event) => handleScratchEnd(area, event));
        });

        window.addEventListener("resize", scheduleScratchCanvasResize);
        window.addEventListener("beforeunload", (event) => {
            if (scratchPhase === "idle") {
                return;
            }

            event.preventDefault();
            event.returnValue = "";
        });
    }

    function beginScratchRound() {
        if (scratchPhase !== "idle") {
            return;
        }

        audio.unlock();
        const participantId = workspace.getParticipantId();

        if (!participantId) {
            showScratchAlert("請先輸入抽獎者ID");
            workspace.nodes.twitchIdInput?.focus();
            audio.play("error");
            return;
        }

        if (workspace.getTotalRemaining() < 1) {
            showScratchAlert("獎項已抽完");
            audio.play("error");
            return;
        }

        const selectedPrize = workspace.pickPrizes(1)[0];

        if (!selectedPrize) {
            showScratchAlert("獎項已抽完");
            audio.play("error");
            return;
        }

        currentPrize = selectedPrize;
        currentParticipantId = participantId;
        hintPrizes = buildHintPrizes(currentPrize);
        scratchPhase = "hint-ready";
        isPointerDown = false;
        activeScratchArea = null;
        lastScratchPoint = null;
        workspace.setSettingsLocked(true);
        scratchBoard.classList.remove("is-alert", "is-complete", "is-scratching");
        renderPrizeTicket(currentPrize);
        renderScratchHints(hintPrizes);
        clearAllScratchCovers();
        updateScratchStatus("請先刮開提示區");
        updateScratchUi();
        audio.play("deck-summon");

        window.requestAnimationFrame(() => {
            drawAllScratchCovers();
        });
    }

    function buildHintPrizes(realPrize) {
        const availablePrizes = workspace.getPrizes()
            .filter((prize) => prize?.name && prize.remainingQuantity > 0);
        const remainingByPrizeId = new Map();
        const hints = [realPrize];

        availablePrizes.forEach((prize) => {
            remainingByPrizeId.set(prize.id, Math.max(0, prize.remainingQuantity));
        });

        if (realPrize?.id && remainingByPrizeId.has(realPrize.id)) {
            remainingByPrizeId.set(realPrize.id, Math.max(0, remainingByPrizeId.get(realPrize.id) - 1));
        }

        getShuffledItems(availablePrizes)
            .filter((prize) => prize.id !== realPrize.id && remainingByPrizeId.get(prize.id) > 0)
            .some((prize) => {
                addHintPrize(hints, prize, remainingByPrizeId);
                return hints.length >= scratchHintTargetCount;
            });

        while (hints.length < scratchHintTargetCount) {
            const eligiblePrizes = availablePrizes.filter((prize) => remainingByPrizeId.get(prize.id) > 0);

            if (eligiblePrizes.length < 1) {
                break;
            }

            const nextPrize = eligiblePrizes[Math.floor(Math.random() * eligiblePrizes.length)];
            addHintPrize(hints, nextPrize, remainingByPrizeId);
        }

        return getShuffledItems(hints);
    }

    function addHintPrize(hints, prize, remainingByPrizeId) {
        if (!prize?.id || remainingByPrizeId.get(prize.id) < 1) {
            return;
        }

        hints.push(prize);
        remainingByPrizeId.set(prize.id, remainingByPrizeId.get(prize.id) - 1);
    }

    function getShuffledItems(items) {
        if (window.LotteryCommon?.shuffleArray) {
            return window.LotteryCommon.shuffleArray(items);
        }

        const shuffled = [...items];

        for (let index = shuffled.length - 1; index > 0; index -= 1) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
        }

        return shuffled;
    }

    function handleScratchStart(area, event) {
        if (!canScratch(area)) {
            return;
        }

        event.preventDefault();
        getScratchCanvas(area)?.setPointerCapture?.(event.pointerId);
        isPointerDown = true;
        activeScratchArea = area;
        scratchPhase = area === "hint" ? "hint-scratching" : "prize-scratching";
        scratchBoard.classList.add("is-scratching");
        lastScratchPoint = getCanvasPoint(area, event);
        scratchAt(area, lastScratchPoint, lastScratchPoint);
        updateScratchUi();
    }

    function handleScratchMove(area, event) {
        if (!isPointerDown || activeScratchArea !== area || !canScratch(area)) {
            return;
        }

        event.preventDefault();
        const point = getCanvasPoint(area, event);
        scratchAt(area, point, lastScratchPoint || point);
        lastScratchPoint = point;
    }

    function handleScratchEnd(area, event) {
        if (!isPointerDown || activeScratchArea !== area) {
            return;
        }

        isPointerDown = false;
        lastScratchPoint = null;
        getScratchCanvas(area)?.releasePointerCapture?.(event.pointerId);

        if (scratchPhase === "hint-scratching" || scratchPhase === "prize-scratching") {
            checkScratchProgress(area);
        }
    }

    function canScratch(area) {
        if (!currentPrize) {
            return false;
        }

        if (area === "hint") {
            return scratchPhase === "hint-ready" || scratchPhase === "hint-scratching";
        }

        return area === "prize" && (scratchPhase === "prize-ready" || scratchPhase === "prize-scratching");
    }

    function scratchAt(area, point, previousPoint) {
        const context = getScratchContext(area);

        if (!context) {
            return;
        }

        const radius = getScratchRadius(area);
        context.save();
        context.globalCompositeOperation = "destination-out";
        context.lineCap = "round";
        context.lineJoin = "round";
        context.lineWidth = radius * 2;
        context.beginPath();
        context.moveTo(previousPoint.x, previousPoint.y);
        context.lineTo(point.x, point.y);
        context.stroke();
        context.beginPath();
        context.arc(point.x, point.y, radius, 0, Math.PI * 2);
        context.fill();
        context.restore();
        playScratchSound();
        scheduleScratchProgressCheck(area);
    }

    function getCanvasPoint(area, event) {
        const canvas = getScratchCanvas(area);
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;

        return {
            x: (event.clientX - rect.left) * scaleX,
            y: (event.clientY - rect.top) * scaleY
        };
    }

    function getScratchRadius(area) {
        const canvas = getScratchCanvas(area);
        const baseSize = Math.min(canvas.width, canvas.height);

        return Math.max(22, Math.min(46, baseSize * 0.095));
    }

    function scheduleScratchProgressCheck(area) {
        if (scratchCheckTimer) {
            return;
        }

        scratchCheckTimer = window.setTimeout(() => {
            scratchCheckTimer = 0;
            checkScratchProgress(area);
        }, 140);
    }

    function checkScratchProgress(area) {
        if (!canScratch(area)) {
            return;
        }

        if (getScratchRatio(area) < scratchRevealThreshold) {
            return;
        }

        if (area === "hint") {
            completeHintArea();
            return;
        }

        completeScratchRound();
    }

    function getScratchRatio(area) {
        const canvas = getScratchCanvas(area);
        const context = getScratchContext(area);

        if (!canvas || !context || canvas.width < 1 || canvas.height < 1) {
            return 0;
        }

        const imageData = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const sampleStep = 8;
        let transparentSamples = 0;
        let totalSamples = 0;

        for (let index = 3; index < imageData.length; index += 4 * sampleStep) {
            totalSamples += 1;

            if (imageData[index] < 24) {
                transparentSamples += 1;
            }
        }

        return totalSamples > 0 ? transparentSamples / totalSamples : 0;
    }

    function completeHintArea() {
        if (!currentPrize || (scratchPhase !== "hint-ready" && scratchPhase !== "hint-scratching")) {
            return;
        }

        scratchPhase = "prize-ready";
        isPointerDown = false;
        activeScratchArea = null;
        clearScratchCover("hint");
        scratchBoard.classList.remove("is-scratching");
        updateScratchStatus("提示已揭曉，請刮開兌獎區");
        audio.play("card-flip", { index: 1 });
        updateScratchUi();
    }

    function revealScratchCard() {
        if (!currentPrize || scratchPhase === "idle" || scratchPhase === "complete") {
            return;
        }

        audio.unlock();
        audio.play("burst", { volume: 0.72 });
        clearAllScratchCovers();
        completeScratchRound();
    }

    function completeScratchRound() {
        if (!currentPrize || scratchPhase === "complete") {
            return;
        }

        scratchPhase = "complete";
        isPointerDown = false;
        activeScratchArea = null;
        lastScratchPoint = null;
        clearAllScratchCovers();
        scratchBoard.classList.remove("is-scratching");
        scratchBoard.classList.add("is-complete");
        workspace.consumePrizes([currentPrize]);
        workspace.addHistory([currentPrize], currentParticipantId);
        updateScratchStatus("抽獎完成");
        audio.play("reward", { volume: 0.86 });
        updateScratchUi();
        scratchConfirmButton?.focus({ preventScroll: true });
    }

    function finishScratchRound() {
        if (scratchPhase !== "complete") {
            return;
        }

        audio.play("ui-click", { volume: 0.65 });
        scratchPhase = "idle";
        currentPrize = null;
        currentParticipantId = "";
        hintPrizes = [];
        isPointerDown = false;
        activeScratchArea = null;
        lastScratchPoint = null;
        scratchBoard.classList.remove("has-ticket", "is-hint-ready", "is-hint-complete", "is-prize-ready", "is-scratching", "is-complete", "is-alert");
        clearAllScratchCovers();
        renderIdleTicket();
        updateScratchStatus("待機中");
        updateScratchUi();
    }

    function renderIdleTicket() {
        if (!scratchPrizeResult) {
            return;
        }

        scratchPrizeResult.style.removeProperty("--scratch-tone");
        scratchTicket?.style.removeProperty("--scratch-tone");
        scratchPrizeSymbol.textContent = "?";
        scratchPrizeRarity.textContent = "刮刮樂";
        scratchPrizeName.textContent = "待機中";
        renderScratchHints([]);
    }

    function renderPrizeTicket(prize) {
        if (!scratchPrizeResult || !prize) {
            return;
        }

        scratchPrizeResult.style.setProperty("--scratch-tone", getScratchTone(prize));
        scratchTicket?.style.setProperty("--scratch-tone", getScratchTone(prize));
        scratchPrizeSymbol.textContent = prize.symbol || prize.rarity || "?";
        scratchPrizeRarity.textContent = prize.rarity || "獎項";
        scratchPrizeName.textContent = prize.name || "未命名獎項";
    }

    function renderScratchHints(items) {
        if (!scratchHintList) {
            return;
        }

        if (!items.length) {
            const placeholder = document.createElement("div");

            placeholder.className = "scratch-hint-placeholder";
            placeholder.textContent = "待機中";
            scratchHintList.replaceChildren(placeholder);
            return;
        }

        const fragment = document.createDocumentFragment();

        items.forEach((item, index) => {
            const hint = document.createElement("article");
            const rarity = document.createElement("span");
            const name = document.createElement("strong");

            hint.className = "scratch-hint-card";
            hint.style.setProperty("--scratch-tone", getScratchTone(item));
            hint.style.setProperty("--hint-delay", `${index * 56}ms`);

            rarity.className = "scratch-hint-rarity";
            rarity.textContent = item.rarity || "獎項";

            name.className = "scratch-hint-name";
            name.textContent = item.name || "未命名獎項";

            hint.append(rarity, name);
            fragment.appendChild(hint);
        });

        scratchHintList.replaceChildren(fragment);
    }

    function getScratchTone(prize) {
        if (typeof prize?.tone === "string" && prize.tone.trim()) {
            return prize.tone;
        }

        const index = Number.isInteger(prize?.rowIndex) ? prize.rowIndex : 0;

        return fallbackPrizeTonePalette[index % fallbackPrizeTonePalette.length];
    }

    function updateScratchUi() {
        const totalRemaining = workspace.getTotalRemaining();
        const isBusy = scratchPhase !== "idle";
        const canReveal = currentPrize && scratchPhase !== "idle" && scratchPhase !== "complete";
        const isEmpty = totalRemaining < 1;

        updateScratchBoardState();

        if (scratchRemainingCount) {
            scratchRemainingCount.textContent = String(totalRemaining);
        }

        if (scratchDrawButton) {
            scratchDrawButton.disabled = isBusy || isEmpty;
            scratchDrawButton.setAttribute("aria-disabled", String(scratchDrawButton.disabled));
        }

        if (scratchRevealButton) {
            scratchRevealButton.disabled = !canReveal;
            scratchRevealButton.setAttribute("aria-disabled", String(scratchRevealButton.disabled));
        }

        if (scratchConfirmButton) {
            scratchConfirmButton.hidden = scratchPhase !== "complete";
            scratchConfirmButton.disabled = scratchPhase !== "complete";
        }

        if (scratchPhase === "idle") {
            updateScratchStatus(workspace.getParticipantId() ? (isEmpty ? "獎項已抽完" : "待機中") : "等待抽獎者ID");
        }
    }

    function updateScratchBoardState() {
        if (!scratchBoard) {
            return;
        }

        const hasTicket = scratchPhase !== "idle";
        const isHintActive = scratchPhase === "hint-ready" || scratchPhase === "hint-scratching";
        const isHintComplete = scratchPhase === "prize-ready" || scratchPhase === "prize-scratching" || scratchPhase === "complete";
        const isPrizeActive = scratchPhase === "prize-ready" || scratchPhase === "prize-scratching";

        scratchBoard.classList.toggle("has-ticket", hasTicket);
        scratchBoard.classList.toggle("is-hint-ready", isHintActive);
        scratchBoard.classList.toggle("is-hint-complete", isHintComplete);
        scratchBoard.classList.toggle("is-prize-ready", isPrizeActive);
        scratchBoard.classList.toggle("is-scratching", scratchPhase === "hint-scratching" || scratchPhase === "prize-scratching");
        scratchBoard.classList.toggle("is-complete", scratchPhase === "complete");
    }

    function updateScratchStatus(text) {
        if (scratchStatus) {
            scratchStatus.textContent = text;
        }

        scratchBoard?.setAttribute("aria-label", text);
    }

    function showScratchAlert(text) {
        updateScratchStatus(text);
        scratchBoard?.classList.add("is-alert");
        window.setTimeout(() => {
            scratchBoard?.classList.remove("is-alert");
            updateScratchUi();
        }, 720);
    }

    function drawAllScratchCovers() {
        drawScratchCover("hint");
        drawScratchCover("prize");
    }

    function drawScratchCover(area) {
        const canvas = getScratchCanvas(area);
        const context = getScratchContext(area);
        const rect = canvas?.getBoundingClientRect();
        const pixelRatio = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));

        if (!canvas || !context || !rect || rect.width < 1 || rect.height < 1) {
            return;
        }

        canvas.width = Math.round(rect.width * pixelRatio);
        canvas.height = Math.round(rect.height * pixelRatio);
        context.setTransform(1, 0, 0, 1, 0, 0);
        drawFoilTexture(context, canvas.width, canvas.height, scratchAreas[area].coverText);
    }

    function drawFoilTexture(context, width, height, label) {
        const gradient = context.createLinearGradient(0, 0, width, height);

        gradient.addColorStop(0, "#fff0f8");
        gradient.addColorStop(0.34, "#d8c9f5");
        gradient.addColorStop(0.58, "#f1a8cf");
        gradient.addColorStop(1, "#8d73bc");

        context.globalCompositeOperation = "source-over";
        context.clearRect(0, 0, width, height);
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);

        context.save();
        context.globalAlpha = 0.38;
        context.strokeStyle = "rgba(255, 247, 252, 0.78)";
        context.lineWidth = Math.max(1, width * 0.003);

        for (let offset = -height; offset < width + height; offset += Math.max(20, width * 0.045)) {
            context.beginPath();
            context.moveTo(offset, height);
            context.lineTo(offset + height, 0);
            context.stroke();
        }

        context.globalAlpha = 0.28;
        context.strokeStyle = "rgba(92, 70, 128, 0.58)";

        for (let offset = -height; offset < width + height; offset += Math.max(34, width * 0.075)) {
            context.beginPath();
            context.moveTo(offset, 0);
            context.lineTo(offset + height, height);
            context.stroke();
        }

        context.restore();
        context.save();
        context.fillStyle = "rgba(91, 67, 124, 0.24)";
        context.strokeStyle = "rgba(255, 247, 252, 0.48)";
        context.lineWidth = Math.max(1, width * 0.002);

        for (let index = 0; index < 18; index += 1) {
            const x = ((index * 73) % Math.max(width, 1)) + 8;
            const y = ((index * 47) % Math.max(height, 1)) + 8;
            const radius = 7 + (index % 4) * 2;
            context.beginPath();
            context.arc(x, y, radius, 0, Math.PI * 2);
            context.fill();
            context.stroke();
        }

        context.restore();
        context.save();
        context.fillStyle = "rgba(255, 247, 252, 0.52)";
        context.font = `900 ${Math.max(26, width * 0.105)}px "Noto Sans TC", sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(label, width / 2, height / 2);
        context.restore();
    }

    function clearAllScratchCovers() {
        clearScratchCover("hint");
        clearScratchCover("prize");
    }

    function clearScratchCover(area) {
        const canvas = getScratchCanvas(area);
        const context = getScratchContext(area);

        if (!canvas || !context) {
            return;
        }

        context.clearRect(0, 0, canvas.width, canvas.height);
    }

    function getScratchCanvas(area) {
        return scratchAreas[area]?.canvas || null;
    }

    function getScratchContext(area) {
        return getScratchCanvas(area)?.getContext("2d", { willReadFrequently: true }) || null;
    }

    function scheduleScratchCanvasResize() {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
            if (scratchPhase === "idle" || scratchPhase === "complete") {
                clearAllScratchCovers();
                return;
            }

            if (scratchPhase === "hint-ready" || scratchPhase === "hint-scratching") {
                drawAllScratchCovers();
                return;
            }

            clearScratchCover("hint");
            drawScratchCover("prize");
        }, 160);
    }

    function playScratchSound() {
        const now = performance.now();

        if (now - scratchSoundAt < 95) {
            return;
        }

        scratchSoundAt = now;
        audio.play("card-deal", { index: Math.floor(now / 95) % 4 });
    }

    function exposePrizeWorkspaceApi() {
        window.prizeWorkspace = {
            getParticipantId: workspace.getParticipantId,
            getPrizes: workspace.getPrizes,
            getTotalRemaining: workspace.getTotalRemaining,
            draw: (options = {}) => workspace.drawPrizes(1, options && typeof options === "object" ? options : {}),
            addHistory: (items, participantId) => workspace.addHistory(items, participantId),
            setSettingsLocked: workspace.setSettingsLocked,
            sync: workspace.sync
        };
    }
});
