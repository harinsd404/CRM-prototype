import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmHost, ask, confirmAction, isConfirmOpen } from "./ConfirmDialog";

describe("ConfirmHost", () => {
  it("호스트가 없으면 window.confirm으로 대신 묻는다", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    expect(await confirmAction("지울까요?")).toBe(true);
    confirm.mockReturnValue(false);
    expect(await confirmAction("지울까요?")).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("확인창을 열면 isConfirmOpen이 true, 닫으면 false가 된다", async () => {
    const user = userEvent.setup();
    render(<ConfirmHost />);
    expect(isConfirmOpen()).toBe(false);

    let result!: Promise<boolean>;
    act(() => {
      result = confirmAction("진행할까요?", { confirmLabel: "진행" });
    });
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("진행할까요?");
    expect(isConfirmOpen()).toBe(true);

    await user.click(screen.getByRole("button", { name: "진행" }));
    expect(await result).toBe(true);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(isConfirmOpen()).toBe(false);
  });

  it("취소하면 null을 돌려준다 (Escape도 같다)", async () => {
    const user = userEvent.setup();
    render(<ConfirmHost />);
    let first!: Promise<string | null>;
    act(() => {
      first = ask("하나", [{ label: "예", value: "yes" }]);
    });
    await user.click(await screen.findByRole("button", { name: "취소" }));
    expect(await first).toBeNull();

    let second!: Promise<string | null>;
    act(() => {
      second = ask("둘", [{ label: "예", value: "yes" }]);
    });
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    expect(await second).toBeNull();
    expect(isConfirmOpen()).toBe(false);
  });

  it("두 번 겹쳐 열어도 차례로 열리고 두 Promise가 모두 끝난다", async () => {
    const user = userEvent.setup();
    render(<ConfirmHost />);

    let first!: Promise<string | null>;
    let second!: Promise<string | null>;
    act(() => {
      first = ask("첫 번째 질문", [{ label: "첫째 확인", value: "a" }]);
      second = ask("두 번째 질문", [{ label: "둘째 확인", value: "b" }]);
    });

    // 앞 요청이 먼저 보이고, 뒤 요청은 대기한다
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("첫 번째 질문");
    expect(screen.queryByText("두 번째 질문")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "첫째 확인" }));
    expect(await first).toBe("a");

    // 앞 요청이 끝나면 뒤 요청이 이어서 열린다 (덮어써서 사라지지 않는다)
    expect(await screen.findByText("두 번째 질문")).toBeInTheDocument();
    expect(isConfirmOpen()).toBe(true);
    await user.click(screen.getByRole("button", { name: "둘째 확인" }));
    expect(await second).toBe("b");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(isConfirmOpen()).toBe(false);
  });
});
