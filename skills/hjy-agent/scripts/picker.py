import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import threading
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

HERE = Path(__file__).resolve().parent
NAMES = {'gemini': 'Gemini', 'deepseek': 'DeepSeek', 'image': '图片'}
TESTED = {'gemini-3.1-pro-preview', 'gemini-3.8-flash', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214'}
INK, MUTED, GREEN, BG = '#123739', '#486362', '#116755', '#f1f5f3'


def panel(*args):
    node = shutil.which('node.exe') or shutil.which('node')
    if not node:
        raise RuntimeError('找不到 Node.js，请安装 Node.js 22 后重新打开。')
    p = subprocess.run([node, str(HERE / 'panel.mjs'), *args], cwd=HERE,
                       capture_output=True, encoding='utf8', errors='replace',
                       creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), timeout=170)
    if p.returncode:
        msg = p.stderr.strip()
        if not msg or len(msg) > 200 or msg.startswith(('SyntaxError', 'Unexpected', 'TypeError')):
            msg = '操作失败，请检查网络、模型权限和配置。'
        raise RuntimeError(msg)
    if args[0] in ('settings', 'catalog', 'state', 'select'):
        return json.loads(p.stdout)
    return p.stdout.strip()


class Picker:
    def __init__(self, root, run=panel):
        self.root, self.run = root, run
        self.pending = queue.Queue()
        self.current, self.pins, self.rows = {}, {}, {}
        self.folder = None
        self.busy = False
        self.history = {}
        self.data = json.loads((HERE.parent / 'references' / 'models.json').read_text(encoding='utf-8-sig'))
        root.title('hjy-agent  ·  模型选择')
        root.configure(bg=BG)
        root.option_add('*Font', ('Microsoft YaHei UI', 10))
        root.option_add('*TCombobox*Listbox.font', ('Consolas', 11))
        style = ttk.Style(root)
        style.theme_use('clam')
        style.configure('TCombobox', padding=6, arrowsize=16)
        style.map('TCombobox', fieldbackground=[('readonly', 'white')], foreground=[('readonly', INK)])
        style.configure('TButton', font=('Microsoft YaHei UI', 10), padding=(10, 7),
                        foreground=INK, background='#e3efea', borderwidth=0)
        style.configure('Save.TButton', foreground='white', background=GREEN)
        style.map('TButton', background=[('disabled', '#e8edeb'), ('active', '#d3e5df')], foreground=[('disabled', '#798987')])
        style.map('Save.TButton', background=[('disabled', '#dce5e0'), ('active', '#084c40')])
        head = tk.Frame(root, bg=INK, padx=22, pady=15)
        head.pack(fill='x')
        self.refresh = ttk.Button(head, text='刷新在线列表', command=self.reload)
        self.refresh.pack(side='right')
        tk.Label(head, text='hjy-agent   /   模型选择', font=('Microsoft YaHei UI', 16, 'bold'),
                 fg='white', bg=INK).pack(anchor='w')
        tk.Label(head, text='打开时只读本机配置。刷新会向中转查询型号，不发起生成。', fg='#c3e1d8', bg=INK).pack(anchor='w')
        body = tk.Frame(root, bg=BG, padx=20, pady=12)
        body.pack(fill='both', expand=True)
        tools = tk.Frame(body, bg=BG)
        tools.pack(fill='x', pady=(0, 10))
        self.open = ttk.Button(tools, text='选择任务目录…', command=self.choose)
        self.open.pack(side='right')
        self.clear = ttk.Button(tools, text='取消关联', command=self.detach)
        self.clear.pack(side='right', padx=8)
        self.target = tk.Label(tools, bg=BG, fg=INK, anchor='w', justify='left', wraplength=410)
        self.target.pack(side='left', fill='x', expand=True)
        for n, label in NAMES.items():
            row = tk.Frame(body, bg='white', padx=14, pady=9)
            row.pack(fill='x', pady=(0, 8))
            row.columnconfigure(1, weight=1)
            tk.Label(row, text=label, bg='white', fg=INK, font=('Microsoft YaHei UI', 11, 'bold'),
                     width=10, anchor='w').grid(row=0, column=0, sticky='w')
            combo = ttk.Combobox(row, state='readonly', font=('Consolas', 11), width=30)
            combo.grid(row=0, column=1, sticky='ew', padx=(0, 10))
            combo.bind('<<ComboboxSelected>>', lambda e: self.render())
            pin = ttk.Button(row, text='用于任务', command=lambda k=n: self.act('select', k))
            pin.grid(row=0, column=2, padx=4)
            save = ttk.Button(row, text='设为默认', style='Save.TButton', command=lambda k=n: self.act('default', k))
            save.grid(row=0, column=3, padx=4)
            probe = ttk.Button(row, text='短测 · 可能收费', command=lambda k=n: self.act('probe', k))
            if n != 'image':
                probe.grid(row=0, column=4, padx=(4, 0))
            else:
                tk.Label(row, text='仅选版本', bg='white', fg=MUTED, width=14).grid(row=0, column=4)
            note = tk.Label(row, bg='white', fg=MUTED, justify='left', anchor='w', font=('Microsoft YaHei UI', 9))
            note.grid(row=1, column=0, columnspan=5, sticky='ew', pady=(6, 0))
            self.rows[n] = combo, pin, save, probe, note
        tk.Label(body, bg=BG, fg=MUTED, text='任务指定的版本优先。改文字版本会清除该任务的文字授权，换模型后需重新预览。').pack(anchor='w')
        tk.Label(body, bg=BG, fg='#915119', text='图片通道尚未出图，扣费未知。窗口不会发起生图。').pack(anchor='w')
        self.status = tk.Label(body, fg=GREEN, bg=BG, anchor='w', justify='left', wraplength=740)
        self.status.pack(fill='x', pady=(8, 0))
        self.mode = ''
        self.sources = {k: '历史列表' for k in NAMES}
        self.render(True)
        root.protocol('WM_DELETE_WINDOW', self.close)
        self.start(('settings',), '读取本机配置…')
        root.update_idletasks()
        root.minsize(root.winfo_reqwidth(), root.winfo_reqheight()+28)

    def close(self):
        if self.busy:
            messagebox.showinfo('操作进行中', '请等本次操作结束再关闭，以免重复请求。', parent=self.root)
            return
        self.root.destroy()

    def render(self, reset=False):
        self.target.config(text=('已关联  '+(self.folder if len(self.folder)<42 else '…'+self.folder[-40:])+'  /  '+self.mode) if self.folder else '未关联任务  ·  可直接修改本机默认版本')
        for button in (self.refresh, self.open, self.clear):
            button.config(state='disabled' if self.busy or (button is self.clear and not self.folder) else 'normal')
        for n, (combo, pin, save, probe, note) in self.rows.items():
            current = self.current.get(n, {})
            default = current.get('current', '')
            locked = self.pins.get(n, '')
            models = self.data[n]['models']
            choices = list(dict.fromkeys(m for m in [locked, default, *models] if m))
            combo.config(values=choices, state='disabled' if self.busy else 'readonly')
            if reset or combo.get() not in choices:
                combo.set(choices[0] if choices else '')
            m = combo.get()
            ready = not self.busy and bool(m) and bool(current.get('configured'))
            can_pin = self.folder and self.mode != 'quick' and (n == 'image' and self.mode in ('image','full') or n != 'image' and self.mode != 'image')
            pin.config(state='normal' if ready and can_pin and m != locked else 'disabled')
            save.config(state='normal' if ready and current.get('editable') and m != default else 'disabled')
            probe.config(state='normal' if ready and n != 'image' else 'disabled')
            mark = self.history.get(m, '曾实测通过' if m in TESTED else '未验证')
            if n == 'image' and m == 'gpt-image-2':
                mark = '未获图片'
            if not current.get('configured'):
                mark = '检查配置或运行 setup'
            elif m not in models and self.sources[n] == '在线列表':
                mark = '当前未列出'
            source = '临时覆盖' if current.get('override') else '默认'
            note.config(text=f'{source}  {default or "未设置"}    |    任务  {locked or "未指定"}    |    {self.sources[n]} {len(models)} 项    ·    {mark}')

    def choose(self):
        folder = filedialog.askdirectory(title='选择已有 state.json 的 hjy-agent 任务文件夹', mustexist=True)
        if folder:
            if not (Path(folder)/'state.json').is_file():
                self.status.config(text='未找到 state.json，请选择已初始化的任务目录。', fg='#a23a25')
                return
            self.start(('state', folder), '核对任务进度与版本…')

    def detach(self):
        self.folder, self.mode, self.pins = None, '', {}
        self.render(True)
        self.status.config(text='已取消窗口关联。原任务的版本保持不变。', fg=GREEN)

    def reload(self):
        self.start(('catalog',), '正在查询三路中转列表…')

    def act(self, cmd, n):
        if self.busy or n == 'image' and cmd == 'probe':
            return
        model = self.rows[n][0].get()
        if cmd == 'probe':
            prompt = '向已配置中转发送 1 次固定文字短测，可能收费。不会发送任务材料，也不会更改默认值。'
            args = (cmd, n, model)
        elif cmd == 'select':
            if not self.folder:
                return
            prompt = '仅更改该任务，清除原预览。'+('需重新登记文字授权。' if n != 'image' else '')+'\n'+self.folder
            args = (cmd, self.folder, n, model)
        else:
            prompt = '更新本机该服务的默认版本，已锁定版本的任务保持不变。'
            args = (cmd, n, model, 'confirmed')
        if messagebox.askyesno(NAMES[n], model+'\n\n'+prompt+'\n继续吗？', default='no', parent=self.root):
            self.start(args, '正在处理 '+model+'，请稍候…')

    def start(self, args, caption):
        if self.busy:
            return
        self.busy = True
        self.status.config(text=caption, fg=GREEN)
        self.render()
        def worker():
            try:
                self.pending.put((args, self.run(*args), None))
            except Exception as e:
                self.pending.put((args, None, str(e) if isinstance(e, RuntimeError) else '操作超时或返回格式异常，请检查配置和平台记录。'))
        threading.Thread(target=worker, daemon=True).start()
        self.root.after(60, self.poll)

    def poll(self):
        try:
            args, result, error = self.pending.get_nowait()
        except queue.Empty:
            self.root.after(60, self.poll)
            return
        self.busy = False
        cmd = args[0]
        if error:
            if cmd == 'probe':
                self.history[args[2]] = '短测未通过'
                error += ' 如已提交，请核账后再测。'
            self.status.config(text=error, fg='#a23a25')
            self.render()
            return
        if cmd == 'settings':
            self.current = {r['service']:r for r in result}
            msg = '选择版本后点击对应按钮生效。列表为随包快照，操作前会在线核对。'
        elif cmd == 'catalog':
            failed = []
            for r in result:
                n = r['service']
                self.current[n] = r
                if r.get('error'):
                    failed.append(NAMES[n])
                    self.sources[n] = '上次列表'
                else:
                    self.data[n] = r
                    self.sources[n] = '在线列表'
            msg = '、'.join(failed)+' 刷新失败，保留上次列表。' if failed else '已更新型号。实际可用性请以短测结果为准。'
        elif cmd in ('state', 'select'):
            self.folder, self.mode, self.pins = args[1], result['mode'], result['models']
            msg = '已读取任务。' if cmd == 'state' else '已为本任务指定 '+args[3]+'。请在 Codex 中继续。'
        else:
            msg = result
            if cmd == 'default':
                self.current[args[1]]['current'] = args[2]
            else:
                self.history[args[2]] = '本次短测成功'
        self.status.config(text=msg, fg=GREEN)
        self.render(cmd in ('state','settings'))


if __name__ == '__main__':
    root = tk.Tk()
    try:
        Picker(root)
        root.mainloop()
    except Exception:
        messagebox.showerror('hjy-agent', '无法启动，请检查技能文件是否齐全以及 Python 和 Tk 是否可用。')
        raise
