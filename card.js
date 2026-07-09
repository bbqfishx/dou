document.addEventListener("DOMContentLoaded", () => {
    const workspace = window.LotteryCommon.createWorkspace();
    const audio = workspace.audio;
    const arcaneBoard = document.getElementById("arcaneBoard");
    const deckRemainingCount = document.getElementById("deckRemainingCount");
    const cardDeckButton = document.getElementById("cardDeckButton");
    const cardFan = document.getElementById("cardFan");
    const arcaneConfirmButton = document.getElementById("arcaneConfirmButton");
    const candidateCardLimit = 5;

    let cardDrawPhase = "idle";
    let selectedCandidateIndex = -1;
    let candidateCards = [];
    const cardDrawTimers = new Set();

    setupCardDraw();
    exposePrizeWorkspaceApi();
    updateCardDrawUi();

    workspace.onChange(() => {
        if (cardDrawPhase === "idle") {
            updateCardDrawUi();
        }
    });

    function setupCardDraw() {
        if (!cardDeckButton || !cardFan) {
            return;
        }

        cardDeckButton.addEventListener("click", beginCardCandidateDraw);
        arcaneConfirmButton?.addEventListener("click", confirmCardDrawResult);
        cardFan.addEventListener("click", (event) => {
            const card = event.target.closest("[data-candidate-index]");

            if (!card) {
                return;
            }

            selectCandidateCard(Number.parseInt(card.dataset.candidateIndex, 10));
        });
    }

    function beginCardCandidateDraw() {
        if (cardDrawPhase !== "idle") {
            return;
        }

        audio.unlock();

        if (!workspace.getParticipantId()) {
            audio.play("error");
            setArcaneStatus("請先輸入抽獎者ID");
            arcaneBoard?.classList.add("is-alert");
            workspace.nodes.twitchIdInput?.focus();
            scheduleCardDrawStep(() => {
                arcaneBoard?.classList.remove("is-alert");
                updateCardDrawUi();
            }, 780);
            return;
        }

        if (workspace.getTotalRemaining() < 1) {
            audio.play("error");
            setArcaneStatus("獎項已抽完");
            updateCardDrawUi();
            return;
        }

        clearCardDrawTimers();
        hideArcaneConfirm();
        cardFan.replaceChildren();
        candidateCards = workspace.pickPrizes(candidateCardLimit);
        selectedCandidateIndex = -1;
        cardDrawPhase = "drawing";
        workspace.setSettingsLocked(true);
        arcaneBoard?.classList.remove("is-complete", "is-alert", "is-returning");
        arcaneBoard?.classList.add("is-drawing");
        cardFan.dataset.state = "drawing";
        setArcaneStatus("召喚候選卡");
        audio.play("deck-summon");
        renderCandidateCards(candidateCards);
        playCandidateDealSounds(candidateCards.length);
        updateCardDrawUi({ preserveStatus: true });

        scheduleCardDrawStep(() => {
            if (cardDrawPhase !== "drawing") {
                return;
            }

            cardDrawPhase = "choosing";
            arcaneBoard?.classList.remove("is-drawing");
            arcaneBoard?.classList.add("is-choosing");
            cardFan.dataset.state = "choosing";
            setArcaneStatus("選擇一張卡牌");
            updateCandidateCardButtons();
            updateCardDrawUi({ preserveStatus: true });
        }, 720);
    }

    function selectCandidateCard(index) {
        if (cardDrawPhase !== "choosing" || !Number.isInteger(index)) {
            return;
        }

        const selectedPrize = candidateCards[index];

        if (!selectedPrize) {
            return;
        }

        const participantId = workspace.getParticipantId();

        if (!participantId) {
            audio.play("error");
            setArcaneStatus("請先輸入抽獎者ID");
            workspace.nodes.twitchIdInput?.focus();
            return;
        }

        audio.unlock();
        audio.play("card-select");
        cardDrawPhase = "revealing";
        selectedCandidateIndex = index;
        arcaneBoard?.classList.remove("is-choosing");
        arcaneBoard?.classList.add("is-revealing");
        cardFan.dataset.state = "revealing";
        setArcaneStatus("揭示卡牌");
        revealCandidateCards(index);
        playRevealSounds(candidateCards.length);
        updateCardDrawUi({ preserveStatus: true });

        scheduleCardDrawStep(() => {
            if (cardDrawPhase !== "revealing") {
                return;
            }

            workspace.consumePrizes([selectedPrize]);
            workspace.addHistory([selectedPrize], participantId);
            audio.play("reward", { volume: 0.78 });
            setArcaneStatus("抽卡完成");
            arcaneBoard?.classList.remove("is-revealing");
            arcaneBoard?.classList.add("is-complete");
            cardDrawPhase = "complete";
            showArcaneConfirm();
            updateCardDrawUi({ preserveStatus: true });
        }, 760);
    }

    function renderCandidateCards(items) {
        if (!cardFan) {
            return;
        }

        const fragment = document.createDocumentFragment();
        const count = items.length;

        items.forEach((item, index) => {
            const card = document.createElement("button");
            const cardInner = document.createElement("span");
            const back = document.createElement("span");
            const backMark = document.createElement("span");
            const front = document.createElement("span");
            const rarity = document.createElement("span");
            const glow = document.createElement("span");
            const numberMark = document.createElement("span");
            const offset = index - (count - 1) / 2;

            card.className = "candidate-card";
            card.type = "button";
            card.disabled = true;
            card.dataset.candidateIndex = String(index);
            card.style.setProperty("--card-tone", item.tone);
            card.style.setProperty("--card-index", String(index));
            card.style.setProperty("--card-count", String(count));
            card.style.setProperty("--card-offset", String(offset));
            card.style.setProperty("--deal-delay", `${index * 68}ms`);
            card.setAttribute("aria-label", `候選卡 ${index + 1}`);

            cardInner.className = "candidate-card-inner";
            back.className = "candidate-card-face candidate-card-back";
            backMark.className = "candidate-card-back-mark";
            front.className = "candidate-card-face candidate-card-front";
            rarity.className = "candidate-card-rarity";
            rarity.textContent = item.rarity;
            glow.className = "candidate-card-glow";
            numberMark.className = "candidate-card-number";
            numberMark.textContent = String(index + 1);
            numberMark.setAttribute("aria-hidden", "true");

            back.appendChild(backMark);
            front.append(rarity, glow);
            cardInner.append(back, front);
            card.append(cardInner, numberMark);
            fragment.appendChild(card);
        });

        cardFan.style.setProperty("--candidate-count", String(count));
        cardFan.replaceChildren(fragment);
    }

    function playCandidateDealSounds(count) {
        for (let index = 0; index < count; index += 1) {
            scheduleCardDrawStep(() => {
                audio.play("card-deal", { index });
            }, 84 + index * 68);
        }
    }

    function playRevealSounds(count) {
        for (let index = 0; index < count; index += 1) {
            scheduleCardDrawStep(() => {
                audio.play("card-flip", { index });
            }, index * 46);
        }
    }

    function updateCandidateCardButtons() {
        cardFan.querySelectorAll("[data-candidate-index]").forEach((card) => {
            card.disabled = cardDrawPhase !== "choosing";
            card.classList.toggle("is-choosable", cardDrawPhase === "choosing");
        });
    }

    function revealCandidateCards(selectedIndex) {
        cardFan.querySelectorAll("[data-candidate-index]").forEach((card) => {
            const index = Number.parseInt(card.dataset.candidateIndex, 10);
            const isSelected = index === selectedIndex;

            card.disabled = true;
            card.classList.remove("is-choosable");
            card.classList.add("is-revealed");
            card.classList.toggle("is-selected", isSelected);
            card.classList.toggle("is-not-selected", !isSelected);
            card.setAttribute("aria-pressed", String(isSelected));
        });
    }

    function markReturningCards(selectedIndex) {
        cardFan.querySelectorAll("[data-candidate-index]").forEach((card) => {
            const index = Number.parseInt(card.dataset.candidateIndex, 10);

            if (index !== selectedIndex) {
                card.classList.add("is-returning");
                card.disabled = true;
            }
        });

        cardDeckButton?.classList.add("is-receiving");
        audio.play("card-return");
    }

    function removeReturningCards() {
        cardFan.querySelectorAll(".candidate-card.is-returning").forEach((card) => {
            card.remove();
        });

        cardDeckButton?.classList.remove("is-receiving");
    }

    function destroySelectedCard(selectedIndex) {
        const selectedCard = cardFan.querySelector(`[data-candidate-index="${selectedIndex}"]`);

        if (selectedCard) {
            selectedCard.querySelectorAll(".destruction-shard").forEach((shard) => shard.remove());
            selectedCard.classList.add("is-destroying");
            createDestructionShards(selectedCard);
            audio.play("card-destroy");
        }
    }

    function createDestructionShards(card) {
        const shardCount = 14;

        for (let index = 0; index < shardCount; index += 1) {
            const shard = document.createElement("span");
            const angle = (Math.PI * 2 * index) / shardCount;
            const distance = 52 + (index % 5) * 11;
            const x = Math.round(Math.cos(angle) * distance);
            const y = Math.round(Math.sin(angle) * distance - 18);
            const rotation = Math.round((index - shardCount / 2) * 29);

            shard.className = "destruction-shard";
            shard.style.setProperty("--shard-x", `${x}px`);
            shard.style.setProperty("--shard-y", `${y}px`);
            shard.style.setProperty("--shard-r", `${rotation}deg`);
            shard.style.setProperty("--shard-delay", `${index * 18}ms`);
            card.appendChild(shard);
        }
    }

    function startDeckShuffle() {
        cardDeckButton?.classList.add("is-shuffling");
        audio.play("deck-shuffle");
    }

    function confirmCardDrawResult() {
        if (cardDrawPhase !== "complete" || selectedCandidateIndex < 0) {
            return;
        }

        audio.unlock();
        audio.play("ui-click", { volume: 0.65 });
        hideArcaneConfirm();
        markReturningCards(selectedCandidateIndex);
        destroySelectedCard(selectedCandidateIndex);
        cardDrawPhase = "returning";
        arcaneBoard?.classList.remove("is-complete");
        arcaneBoard?.classList.add("is-returning");
        updateCardDrawUi({ preserveStatus: true });

        scheduleCardDrawStep(() => {
            startDeckShuffle();
        }, 620);

        scheduleCardDrawStep(() => {
            removeReturningCards();
        }, 1180);

        scheduleCardDrawStep(() => {
            finishCardDrawRound();
        }, 1500);
    }

    function finishCardDrawRound() {
        cardFan?.replaceChildren();
        candidateCards = [];
        selectedCandidateIndex = -1;
        cardDrawPhase = "idle";
        arcaneBoard?.classList.remove("is-drawing", "is-choosing", "is-revealing", "is-complete", "is-returning", "is-alert");
        cardDeckButton?.classList.remove("is-receiving", "is-shuffling");

        if (cardFan) {
            cardFan.dataset.state = "idle";
        }

        hideArcaneConfirm();
        updateCardDrawUi();
    }

    function updateCardDrawUi(options = {}) {
        const totalRemaining = workspace.getTotalRemaining();

        if (deckRemainingCount) {
            deckRemainingCount.textContent = String(totalRemaining);
        }

        if (cardDeckButton) {
            const isBusy = cardDrawPhase !== "idle";
            const isEmpty = totalRemaining < 1;

            cardDeckButton.disabled = isBusy || isEmpty;
            cardDeckButton.setAttribute("aria-disabled", String(cardDeckButton.disabled));
        }

        if (options.preserveStatus || cardDrawPhase !== "idle") {
            return;
        }

        if (totalRemaining < 1) {
            setArcaneStatus("獎項已抽完");
            return;
        }

        setArcaneStatus(workspace.getParticipantId() ? "牌堆就緒" : "等待抽獎者ID");
    }

    function showArcaneConfirm() {
        if (!arcaneConfirmButton) {
            return;
        }

        arcaneConfirmButton.hidden = false;
        arcaneConfirmButton.disabled = false;
        arcaneConfirmButton.focus({ preventScroll: true });
    }

    function hideArcaneConfirm() {
        if (!arcaneConfirmButton) {
            return;
        }

        arcaneConfirmButton.hidden = true;
        arcaneConfirmButton.disabled = true;
    }

    function setArcaneStatus(text) {
        arcaneBoard?.setAttribute("aria-label", text);
    }

    function scheduleCardDrawStep(callback, delay) {
        const timer = window.setTimeout(() => {
            cardDrawTimers.delete(timer);
            callback();
        }, delay);

        cardDrawTimers.add(timer);
        return timer;
    }

    function clearCardDrawTimers() {
        cardDrawTimers.forEach((timer) => {
            window.clearTimeout(timer);
        });
        cardDrawTimers.clear();
    }

    function exposePrizeWorkspaceApi() {
        window.prizeWorkspace = {
            getParticipantId: workspace.getParticipantId,
            getPrizes: workspace.getPrizes,
            getTotalRemaining: workspace.getTotalRemaining,
            getCandidates: (count = candidateCardLimit) => workspace.pickPrizes(count),
            draw: (options = {}) => workspace.drawPrizes(1, options && typeof options === "object" ? options : {}),
            addHistory: (items, participantId) => workspace.addHistory(items, participantId),
            setSettingsLocked: workspace.setSettingsLocked,
            sync: workspace.sync
        };
    }
});
