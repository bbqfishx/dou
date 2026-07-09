document.addEventListener("DOMContentLoaded", () => {
    const workspace = window.LotteryCommon.createWorkspace();
    const audio = workspace.audio;
    const scene = document.getElementById("machineScene");
    const machine = document.getElementById("gachaMachine");
    const machineDome = document.getElementById("machineDome");
    const chuteTarget = document.getElementById("chuteTarget");
    const dropLayer = document.getElementById("dropLayer");
    const revealStage = document.getElementById("revealStage");
    const fxBurstStage = document.getElementById("fxBurstStage");
    const burstCore = document.getElementById("burstCore");
    const statusLine = document.getElementById("gachaStatus");
    const prizeModal = document.getElementById("prizeModal");
    const modalPrizeGrid = document.getElementById("modalPrizeGrid");
    const inventoryTotalRemaining = document.getElementById("inventoryTotalRemaining");
    const controls = Array.from(document.querySelectorAll(".draw-control"));
    const modalClosers = Array.from(document.querySelectorAll("[data-close-modal]"));
    const maxVisibleDomeCapsules = 40;
    const domeCapsuleSize = 38;
    const capsuleThemes = [
        ["#ef8bb6", "#8580c4"],
        ["#fffaf7", "#5f4f3a"],
        ["#f4a3c8", "#746faf"],
        ["#fff2f8", "#ef8bb6"],
        ["#6862a8", "#c4aa8a"]
    ];

    let isDrawing = false;
    let innerCapsuleIdleTween = null;
    let machineIdleTimeline = null;
    let earIdleTimeline = null;

    if (!window.gsap) {
        statusLine.textContent = "GSAP 未載入";
        controls.forEach((control) => {
            control.disabled = true;
        });
        return;
    }

    setupLeaveGuard();
    setupModalControls();
    setupDrawControls();
    setupIdleAnimations();
    renderDomeCapsules();
    updateControls();

    workspace.onChange(() => {
        renderDomeCapsules();
        updateControls();
    });

    function setupLeaveGuard() {
        window.addEventListener("beforeunload", (event) => {
            event.preventDefault();
            event.returnValue = "";
        });
    }

    function setupModalControls() {
        modalClosers.forEach((closer) => {
            closer.addEventListener("click", () => {
                audio.play("ui-click");
                closePrizeModal();
            });
        });
    }

    function setupDrawControls() {
        controls.forEach((control) => {
            control.addEventListener("click", () => {
                audio.unlock();
                runDraw(Number(control.dataset.draw), control);
            });
        });
    }

    function setupIdleAnimations() {
        gsap.set(".ear-left", { transformOrigin: "88% 96%", rotation: -34 });
        gsap.set(".ear-right", { transformOrigin: "12% 96%", rotation: 34 });

        machineIdleTimeline = gsap.timeline({ repeat: -1, yoyo: true });
        machineIdleTimeline.to(machine, {
            y: -3,
            duration: 1.8,
            ease: "sine.inOut"
        });

        earIdleTimeline = gsap.timeline({ repeat: -1, yoyo: true });
        earIdleTimeline
            .to(".ear-left", { rotation: -29, duration: 1.65, ease: "sine.inOut" }, 0)
            .to(".ear-right", { rotation: 29, duration: 1.65, ease: "sine.inOut" }, 0);
    }

    function updateControls() {
        const totalRemaining = workspace.getTotalRemaining();
        const hasParticipant = Boolean(workspace.getParticipantId());
        const shouldDisable = isDrawing || totalRemaining < 1 || !hasParticipant;

        if (inventoryTotalRemaining) {
            inventoryTotalRemaining.textContent = String(totalRemaining);
        }

        controls.forEach((control) => {
            control.disabled = shouldDisable;
            control.setAttribute("aria-disabled", String(shouldDisable));
            control.dataset.disabledReason = isDrawing
                ? "drawing"
                : totalRemaining < 1
                    ? "empty"
                    : !hasParticipant
                        ? "missing-participant"
                        : "";
        });

        if (isDrawing) {
            return;
        }

        if (totalRemaining < 1) {
            statusLine.textContent = "獎項已抽完";
            return;
        }

        statusLine.textContent = hasParticipant ? "待機中" : "請先輸入抽獎者圖奇ID";
    }

    function renderDomeCapsules() {
        if (!machineDome) {
            return;
        }

        machineDome.querySelectorAll(".inner-capsule").forEach((capsule) => capsule.remove());

        const visibleItems = getVisibleDomeCapsuleItems();
        const mixedCapsules = window.LotteryCommon.shuffleArray(visibleItems);
        const points = createDomeCapsulePoints(mixedCapsules.length, domeCapsuleSize);

        mixedCapsules.forEach((item, index) => {
            const capsule = document.createElement("span");
            const theme = item.tone ? [item.tone, item.tone] : capsuleThemes[index % capsuleThemes.length];
            const point = points[index];

            capsule.className = "inner-capsule";
            capsule.style.setProperty("--cap-a", theme[0]);
            capsule.style.setProperty("--cap-b", theme[1]);
            capsule.style.left = `${point.x}%`;
            capsule.style.top = `${point.y}%`;
            capsule.style.zIndex = String(point.z);
            capsule.style.setProperty("--cap-size", `${domeCapsuleSize}px`);
            machineDome.appendChild(capsule);
        });

        restartInnerCapsuleIdleTween();
    }

    function getVisibleDomeCapsuleItems() {
        const prizeRows = workspace.getPrizes().filter((item) => item.name && item.remainingQuantity > 0);
        const totalRemaining = prizeRows.reduce((total, item) => total + item.remainingQuantity, 0);

        if (totalRemaining <= maxVisibleDomeCapsules) {
            return expandDomeCapsuleItems(prizeRows);
        }

        const visibleCounts = distributeVisibleCapsuleCounts(prizeRows, totalRemaining);

        return prizeRows.flatMap((item) => Array.from({ length: visibleCounts.get(item.id) || 0 }, () => item));
    }

    function expandDomeCapsuleItems(items) {
        return items.flatMap((item) => Array.from({ length: item.remainingQuantity }, () => item));
    }

    function distributeVisibleCapsuleCounts(items, totalRemaining) {
        const visibleTotal = Math.min(maxVisibleDomeCapsules, totalRemaining);
        const counts = new Map();
        const visibleItems = items.length > visibleTotal
            ? [...items].sort((a, b) => b.remainingQuantity - a.remainingQuantity).slice(0, visibleTotal)
            : items;
        const weightedItems = visibleItems.map((item) => {
            const exact = (item.remainingQuantity / totalRemaining) * visibleTotal;
            const base = Math.floor(exact);

            return {
                item,
                exact,
                remainder: exact - base,
                count: Math.max(1, base)
            };
        });

        let assigned = weightedItems.reduce((total, entry) => total + entry.count, 0);

        while (assigned > visibleTotal) {
            const target = weightedItems
                .filter((entry) => entry.count > 1)
                .sort((a, b) => a.remainder - b.remainder || b.count - a.count)[0];

            if (!target) {
                break;
            }

            target.count -= 1;
            assigned -= 1;
        }

        while (assigned < visibleTotal) {
            const target = weightedItems
                .sort((a, b) => b.remainder - a.remainder || b.item.remainingQuantity - a.item.remainingQuantity)[0];

            if (!target) {
                break;
            }

            target.count += 1;
            target.remainder = 0;
            assigned += 1;
        }

        weightedItems.forEach((entry) => {
            counts.set(entry.item.id, entry.count);
        });

        return counts;
    }

    function createDomeCapsulePoints(total, capsuleSize) {
        const metrics = getDomeCapsuleLayoutMetrics(capsuleSize);
        const centers = [];
        const attemptsPerCapsule = total > 36 ? 12 : 22;

        for (let index = 0; index < total; index += 1) {
            let bestCenter = null;
            let bestScore = Number.NEGATIVE_INFINITY;

            for (let attempt = 0; attempt < attemptsPerCapsule; attempt += 1) {
                const center = getRandomDomeCapsuleCenter(metrics);
                const distanceScore = getNearestCapsuleDistance(center, centers, metrics);
                const lowerAreaNudge = ((center.y - metrics.minCenterY) / (metrics.maxCenterY - metrics.minCenterY)) * 5;
                const score = Math.min(distanceScore, capsuleSize * 1.4) + lowerAreaNudge + Math.random() * capsuleSize * 0.45;

                if (score > bestScore) {
                    bestScore = score;
                    bestCenter = center;
                }
            }

            centers.push(bestCenter);
        }

        return centers.map((center) => domeCenterToTopLeft(center.x, center.y, capsuleSize, metrics.domeWidth, metrics.domeHeight));
    }

    function getDomeCapsuleLayoutMetrics(capsuleSize) {
        const domeWidth = machineDome.clientWidth || 250;
        const domeHeight = machineDome.clientHeight || 178;
        const motionSafeMargin = 2;
        const halfX = ((capsuleSize / 2 + motionSafeMargin) / domeWidth) * 100;
        const halfY = ((capsuleSize / 2 + motionSafeMargin) / domeHeight) * 100;

        return {
            domeWidth,
            domeHeight,
            halfX,
            halfY,
            minCenterY: Math.max(27, halfY + 1),
            maxCenterY: Math.min(91, 100 - halfY - 1)
        };
    }

    function getRandomDomeCapsuleCenter(metrics) {
        const yProgress = Math.random() < 0.58 ? Math.pow(Math.random(), 0.55) : Math.random();
        const centerY = metrics.minCenterY + yProgress * (metrics.maxCenterY - metrics.minCenterY);
        const xRange = getDomeSafeCenterXRange(centerY, metrics.halfX);

        return {
            x: xRange.min + Math.random() * (xRange.max - xRange.min),
            y: centerY
        };
    }

    function getNearestCapsuleDistance(center, centers, metrics) {
        if (centers.length < 1) {
            return 100;
        }

        return Math.min(...centers.map((item) => {
            const deltaX = ((center.x - item.x) / 100) * metrics.domeWidth;
            const deltaY = ((center.y - item.y) / 100) * metrics.domeHeight;

            return Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        }));
    }

    function getDomeSafeCenterXRange(centerY, halfX) {
        const domeCenterX = 50;
        const domeSideHalfWidth = 43;
        const domeArcCenterY = 56;
        const domeArcRadiusY = 46;
        const arcRatio = (centerY - domeArcCenterY) / domeArcRadiusY;
        const safeHalfWidth = centerY < domeArcCenterY
            ? domeSideHalfWidth * Math.sqrt(Math.max(0.18, 1 - arcRatio * arcRatio))
            : domeSideHalfWidth;
        const min = domeCenterX - safeHalfWidth + halfX;
        const max = domeCenterX + safeHalfWidth - halfX;

        if (min > max) {
            return { min: domeCenterX, max: domeCenterX };
        }

        return { min, max };
    }

    function domeCenterToTopLeft(centerX, centerY, capsuleSize, domeWidth, domeHeight) {
        const halfWidth = (capsuleSize / 2 / domeWidth) * 100;
        const halfHeight = (capsuleSize / 2 / domeHeight) * 100;

        return {
            x: centerX - halfWidth,
            y: centerY - halfHeight,
            z: 2 + Math.round(centerY)
        };
    }

    function restartInnerCapsuleIdleTween() {
        innerCapsuleIdleTween?.kill();

        if (!window.gsap || !document.querySelector(".inner-capsule")) {
            return;
        }

        innerCapsuleIdleTween = gsap.to(".inner-capsule", {
            y: () => gsap.utils.random(-7, 7),
            x: () => gsap.utils.random(-5, 5),
            rotation: () => gsap.utils.random(-18, 18),
            duration: () => gsap.utils.random(1.0, 1.7),
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            stagger: 0.06
        });
    }

    function runDraw(count, trigger) {
        if (isDrawing) {
            return;
        }

        const participantId = workspace.getParticipantId();

        if (!participantId) {
            statusLine.textContent = "請先輸入抽獎者圖奇ID";
            audio.play("error");
            workspace.nodes.twitchIdInput?.focus();
            updateControls();
            return;
        }

        const selectedPrizes = workspace.pickPrizes(count);

        if (selectedPrizes.length < 1) {
            statusLine.textContent = "獎項已抽完";
            audio.play("error");
            updateControls();
            return;
        }

        isDrawing = true;
        count = selectedPrizes.length;
        workspace.setSettingsLocked(true);
        updateControls();
        closePrizeModal({ immediate: true });
        clearRound();

        const capsules = Array.from({ length: count }, (_, index) => createDropCapsule(index, selectedPrizes[index]?.tone));
        const burst = createBurstParts(count);
        const flight = calculateFlight(count);
        const burstHost = fxBurstStage || revealStage;

        positionFxBurstStage();

        capsules.forEach((capsule, index) => {
            capsule.style.left = `${flight.starts[index].x}px`;
            capsule.style.top = `${flight.starts[index].y}px`;
            dropLayer.appendChild(capsule);
            gsap.set(capsule, { autoAlpha: 0, scale: 0.82 });
        });

        burstHost.appendChild(burstCore);
        burst.all.forEach((part) => burstHost.appendChild(part));
        statusLine.textContent = count === 1 ? "單抽啟動" : `${count}連抽啟動`;

        const knob = trigger.querySelector(".knob-face");
        const capsuleTops = capsules.map((capsule) => capsule.querySelector(".drop-capsule-top"));
        const capsuleBottoms = capsules.map((capsule) => capsule.querySelector(".drop-capsule-bottom"));
        const capsuleBands = capsules.map((capsule) => capsule.querySelector(".drop-capsule-band"));
        const revealStart = count === 1 ? 1.78 : 1.98;
        const openStart = revealStart + 0.34;
        const burstStart = openStart + 0.02;
        const resultStart = burstStart + 0.62;
        let hasPresentedResults = false;

        const presentResults = () => {
            if (hasPresentedResults) {
                return;
            }

            hasPresentedResults = true;
            audio.stopLoop("machine-spin");
            showPrizeModal(selectedPrizes);
            workspace.consumePrizes(selectedPrizes);
            workspace.addHistory(selectedPrizes, participantId);
            statusLine.textContent = "開獎完成";
            isDrawing = false;
            machineIdleTimeline?.timeScale(1);
            earIdleTimeline?.timeScale(1);
            innerCapsuleIdleTween?.timeScale(1);
            updateControls();
        };

        const timeline = gsap.timeline({
            defaults: { ease: "power2.out" },
            onComplete: presentResults
        });

        machineIdleTimeline?.pause();
        gsap.set(machine, { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });
        earIdleTimeline?.timeScale(1.25);
        innerCapsuleIdleTween?.timeScale(count === 1 ? 2.2 : 3.2);
        audio.play("draw-start");

        timeline
            .add(() => audio.startLoop("machine-spin"), 0.12)
            .add(() => audio.stopLoop("machine-spin"), count === 1 ? 0.96 : 1.16)
            .to(knob, {
                rotation: count === 1 ? "+=360" : "+=720",
                duration: count === 1 ? 0.58 : 0.82,
                ease: "back.inOut(1.7)"
            }, 0)
            .to(machineDome, {
                y: -3,
                rotation: () => gsap.utils.random(-0.8, 0.8),
                scaleX: 1.004,
                scaleY: 0.996,
                transformOrigin: "50% 86%",
                duration: 0.08,
                repeat: count === 1 ? 7 : 12,
                yoyo: true,
                ease: "power1.inOut"
            }, 0.16)
            .to(".inner-capsule", {
                x: () => gsap.utils.random(-15, 15),
                y: () => gsap.utils.random(-14, 8),
                rotation: () => gsap.utils.random(-48, 48),
                duration: 0.08,
                repeat: count === 1 ? 7 : 12,
                yoyo: true,
                stagger: { each: 0.006, from: "random" },
                ease: "power1.inOut"
            }, 0.16)
            .to(machine, {
                y: 7,
                scaleX: 1.01,
                scaleY: 0.985,
                duration: 0.13,
                ease: "power2.in"
            }, 0.14)
            .to(machine, {
                x: -5,
                rotation: count === 1 ? -0.7 : -1,
                duration: 0.048,
                repeat: count === 1 ? 8 : 14,
                yoyo: true,
                ease: "power1.inOut"
            }, 0.28)
            .to(machine, {
                x: 0,
                y: 0,
                rotation: 0,
                scaleX: 1,
                scaleY: 1,
                duration: 0.32,
                ease: "elastic.out(1, 0.58)"
            }, count === 1 ? 0.78 : 0.98)
            .add(() => machineIdleTimeline?.restart(), count === 1 ? 1.18 : 1.38)
            .to(capsules, {
                autoAlpha: 1,
                scale: 1,
                duration: 0.08,
                stagger: count === 1 ? 0 : 0.05
            }, 0.68);

        capsules.forEach((capsule, index) => {
            const start = flight.starts[index];
            const end = flight.ends[index];
            const sidePush = (index - (count - 1) / 2) * 8;
            const dropSoundTime = 1.03 + (count === 1 ? 0 : index * 0.08);

            timeline.add(() => {
                audio.play("capsule-drop", {
                    rate: 0.94 + index * 0.035,
                    volume: count === 1 ? 1 : 0.72
                });
            }, dropSoundTime);

            timeline.to(capsule, {
                keyframes: [
                    { x: sidePush, y: 44, rotation: 0, duration: 0.22, ease: "power1.in" },
                    { x: end.x - start.x + sidePush, y: end.y - start.y - 34, rotation: 0, duration: 0.42, ease: "power1.out" },
                    { x: end.x - start.x, y: end.y - start.y, rotation: 0, duration: 0.36, ease: "bounce.out" }
                ]
            }, 0.76 + (count === 1 ? 0 : index * 0.05));
        });

        timeline
            .add(() => {
                statusLine.textContent = "轉蛋開啟中";
            }, revealStart)
            .to(capsules, {
                x: (index) => flight.center.x - flight.starts[index].x + flight.cluster[index].x,
                y: (index) => flight.center.y - flight.starts[index].y + flight.cluster[index].y - 42,
                rotation: 0,
                scale: 1,
                duration: 0.34,
                stagger: 0,
                ease: "power2.out"
            }, revealStart)
            .to(capsuleBands, { autoAlpha: 0, duration: 0.06 }, openStart)
            .add(() => audio.play("capsule-open", { volume: 0.94 }), openStart)
            .to(capsuleTops, {
                y: -34,
                x: -12,
                rotation: -34,
                duration: 0.36,
                stagger: 0,
                ease: "back.out(2.2)"
            }, openStart + 0.02)
            .to(capsuleBottoms, {
                y: 24,
                x: 10,
                rotation: 26,
                duration: 0.36,
                stagger: 0,
                ease: "back.out(2.2)"
            }, openStart + 0.02)
            .to(burstCore, {
                autoAlpha: 1,
                scale: count === 1 ? 7.2 : 8.8,
                duration: 0.22,
                ease: "power3.out"
            }, openStart)
            .add(() => {
                audio.play("burst", { volume: 0.92 });
                audio.stopLoop("machine-spin");
            }, burstStart)
            .to(burst.rings, {
                autoAlpha: 1,
                scale: (index) => 1.15 + index * 0.5,
                duration: 0.52,
                stagger: 0.06,
                ease: "power2.out"
            }, burstStart)
            .to(burst.rings, { autoAlpha: 0, duration: 0.28, stagger: 0.04 }, burstStart + 0.35)
            .to(burst.rays, {
                autoAlpha: 0.96,
                scaleY: 1.18,
                duration: 0.14,
                stagger: 0.01,
                ease: "power2.out"
            }, burstStart)
            .to(burst.rays, {
                autoAlpha: 0,
                scaleY: 0.08,
                duration: 0.34,
                stagger: 0.006,
                ease: "power2.in"
            }, burstStart + 0.22)
            .to(burst.stars.map((star) => star.element), {
                autoAlpha: 1,
                scale: 1,
                duration: 0.08,
                stagger: 0.008,
                ease: "power1.out"
            }, burstStart + 0.03)
            .to(burst.stars.map((star) => star.element), {
                x: (index) => burst.stars[index].x,
                y: (index) => burst.stars[index].y,
                rotation: (index) => burst.stars[index].rotation,
                autoAlpha: 0,
                scale: 0.2,
                duration: 0.62,
                stagger: 0.008,
                ease: "power3.out"
            }, burstStart + 0.06)
            .to(capsules, { autoAlpha: 0, scale: 0.2, duration: 0.24, stagger: 0 }, burstStart + 0.34)
            .add(presentResults, resultStart)
            .to(burstCore, { autoAlpha: 0, scale: 0.4, duration: 0.34, ease: "power2.in" }, burstStart + 0.56);
    }

    function clearRound() {
        audio.stopLoop("machine-spin");
        dropLayer.innerHTML = "";
        modalPrizeGrid.innerHTML = "";

        const burstHost = fxBurstStage || revealStage;
        burstHost.querySelectorAll(".burst-ring, .burst-ray, .burst-star").forEach((node) => node.remove());
        positionFxBurstStage();
        gsap.set(burstCore, { clearProps: "all" });
    }

    function positionFxBurstStage() {
        if (!fxBurstStage || !revealStage) {
            return;
        }

        const rect = revealStage.getBoundingClientRect();
        fxBurstStage.style.left = `${rect.left + rect.width / 2}px`;
        fxBurstStage.style.top = `${rect.top + rect.height / 2}px`;
        fxBurstStage.style.width = `${rect.width}px`;
        fxBurstStage.style.height = `${rect.height}px`;
    }

    function showPrizeModal(items) {
        renderPrizeCards(items);
        prizeModal.dataset.count = String(items.length);
        prizeModal.classList.add("is-open");
        prizeModal.setAttribute("aria-hidden", "false");
        document.body.classList.add("modal-open");
        audio.play("reward", { volume: items.length === 1 ? 0.86 : 1 });

        gsap.timeline()
            .set(prizeModal, { autoAlpha: 1 })
            .fromTo(".prize-dialog", {
                autoAlpha: 0,
                y: 24,
                scale: 0.82,
                rotation: -2
            }, {
                autoAlpha: 1,
                y: 0,
                scale: 1,
                rotation: 0,
                duration: 0.42,
                ease: "back.out(1.7)"
            }, 0)
            .fromTo(".prize-card", {
                autoAlpha: 0,
                y: 20,
                rotationX: 70,
                scale: 0.84
            }, {
                autoAlpha: 1,
                y: 0,
                rotationX: 0,
                scale: 1,
                duration: 0.38,
                stagger: items.length === 1 ? 0 : 0.035,
                ease: "back.out(1.7)"
            }, 0.12);
    }

    function closePrizeModal(options = {}) {
        if (!prizeModal.classList.contains("is-open") && !options.immediate) {
            return;
        }

        const finishClose = () => {
            prizeModal.classList.remove("is-open");
            prizeModal.setAttribute("aria-hidden", "true");
            document.body.classList.remove("modal-open");
            delete prizeModal.dataset.count;
            modalPrizeGrid.innerHTML = "";
        };

        if (options.immediate) {
            gsap.set(prizeModal, { autoAlpha: 0 });
            finishClose();
            return;
        }

        gsap.to(prizeModal, {
            autoAlpha: 0,
            duration: 0.22,
            ease: "power2.in",
            onComplete: finishClose
        });
    }

    function renderPrizeCards(items) {
        const fragment = document.createDocumentFragment();
        modalPrizeGrid.dataset.count = String(items.length);

        items.forEach((item) => {
            const card = document.createElement("article");
            card.className = "prize-card";
            card.dataset.rarity = item.rarity;
            card.style.setProperty("--card-tone", item.tone);
            card.innerHTML = `
                <span class="prize-symbol">${item.symbol}</span>
                <span class="prize-name">${item.name}</span>
                <span class="prize-rarity">${item.rarity}</span>
            `;
            fragment.appendChild(card);
        });

        modalPrizeGrid.appendChild(fragment);
    }

    function createDropCapsule(index, tone) {
        const capsule = document.createElement("span");
        const theme = tone ? [tone, softenTone(tone)] : capsuleThemes[index % capsuleThemes.length];
        capsule.className = "drop-capsule";
        capsule.style.setProperty("--cap-top", theme[0]);
        capsule.style.setProperty("--cap-bottom", theme[1]);
        capsule.innerHTML = `
            <span class="drop-capsule-top"></span>
            <span class="drop-capsule-bottom"></span>
            <span class="drop-capsule-band"></span>
            <span class="drop-capsule-shine"></span>
        `;
        return capsule;
    }

    function createBurstParts(count) {
        const rings = [];
        const rays = [];
        const stars = [];
        const ringColors = ["#fffaf7", "#ef8bb6", "#8580c4"];
        const rayCount = count === 1 ? 14 : 22;
        const starCount = count === 1 ? 14 : 24;
        const starColors = ["#fffaf7", "#ef8bb6", "#8580c4", "#f4a3c8", "#c4aa8a"];

        ringColors.forEach((color) => {
            const ring = document.createElement("span");
            ring.className = "burst-ring";
            ring.style.setProperty("--ring-color", color);
            rings.push(ring);
        });

        for (let index = 0; index < rayCount; index += 1) {
            const ray = document.createElement("span");
            ray.className = "burst-ray";
            ray.style.setProperty("--ray-angle", `${index * (360 / rayCount)}deg`);
            rays.push(ray);
        }

        for (let index = 0; index < starCount; index += 1) {
            const angle = index * ((Math.PI * 2) / starCount) + gsap.utils.random(-0.12, 0.12);
            const distance = gsap.utils.random(count === 1 ? 58 : 68, count === 1 ? 116 : 142);
            const star = document.createElement("span");

            star.className = "burst-star";
            star.style.setProperty("--star-color", starColors[index % starColors.length]);
            stars.push({
                element: star,
                x: Math.cos(angle) * distance,
                y: Math.sin(angle) * distance,
                rotation: gsap.utils.random(160, 520)
            });
        }

        return {
            all: [...rings, ...rays, ...stars.map((star) => star.element)],
            rings,
            rays,
            stars
        };
    }

    function calculateFlight(count) {
        const sceneRect = scene.getBoundingClientRect();
        const chuteRect = chuteTarget.getBoundingClientRect();
        const stageRect = revealStage.getBoundingClientRect();
        const starts = [];
        const ends = [];
        const cluster = [];
        const chute = {
            x: chuteRect.left - sceneRect.left + chuteRect.width / 2 - 19,
            y: chuteRect.top - sceneRect.top + chuteRect.height / 2 - 19
        };
        const center = {
            x: stageRect.left - sceneRect.left + stageRect.width / 2 - 19,
            y: stageRect.top - sceneRect.top + stageRect.height / 2 - 19
        };

        for (let index = 0; index < count; index += 1) {
            const angle = -Math.PI / 2 + index * ((Math.PI * 2) / Math.max(count, 1));
            const radiusX = count === 1 ? 0 : 48;
            const radiusY = count === 1 ? 0 : 34;

            starts.push({
                x: chute.x + (index - (count - 1) / 2) * 2,
                y: chute.y + 10
            });
            ends.push({
                x: center.x + Math.cos(angle) * radiusX,
                y: center.y + Math.sin(angle) * radiusY
            });
            cluster.push({
                x: Math.cos(angle) * radiusX,
                y: Math.sin(angle) * radiusY
            });
        }

        return {
            starts,
            ends,
            center,
            cluster,
            chute
        };
    }

    function softenTone(color) {
        if (!/^#[0-9a-f]{6}$/i.test(color)) {
            return "#fff7fb";
        }

        const value = Number.parseInt(color.slice(1), 16);
        const r = (value >> 16) & 255;
        const g = (value >> 8) & 255;
        const b = value & 255;

        return `rgb(${Math.round((r + 255) / 2)}, ${Math.round((g + 247) / 2)}, ${Math.round((b + 251) / 2)})`;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }
});
