# @author Vladislav Morozov
# @date 2024-09-30

# #############################
# ####        USAGE        ####
# #############################
# Command example: python ./plot-bench.dev.py freeblockfile
# This gets sent to vitest bench for filtering files ^

import subprocess
import matplotlib.pyplot as plt
import numpy as np
from math import log10
import sys

# Errorbars are standard diviation, so look strange (not the absolute error)
errorbars = False

# What axis will have log scale (parameter, time)
logplots_x_t = [(1, 0)]

print("Asking vitest...")
#vitest_bench_out = b''
vitest_bench_out = subprocess.check_output(['npx', 'vitest', 'bench', '--run', sys.argv[1]])
print("Got bench results!")
vitest_bench_out = vitest_bench_out.decode("utf8")
print(vitest_bench_out)
vitest_bench_out = vitest_bench_out.split("BENCH")[0]
vitest_bench_out = vitest_bench_out.split("✓")[1:] # split different describe.each[k]
vitest_bench_out = list(map(lambda x: list(filter(lambda y: y.strip() != '',x.split('\n')[1:])), vitest_bench_out)) # split by lines inside array
function_name_to_data = {}
data_keys = None
# Extract data from text
for lines in vitest_bench_out:
    keys = list(filter(lambda x: x.strip() != '',lines[0].split(' ')))
    if data_keys: assert(data_keys == keys)
    else: data_keys = keys
    params = None
    name = None
    version_to_data = {}
    for r in lines[1:]:
        n = len(keys)-1
        r = list(filter(lambda x: x.strip() != '' and x != 'slowest' and x != 'fastest',r.split(' ')))
        names = r[:-n]
        data_list = r[-n:]
        data_list[0] = data_list[0].replace(',','')
        data_list[-2] = data_list[-2][1:-1] # remove ± and %
        data_list = list(map(eval, data_list))
        data_map = {}
        for i in range(n):
            data_map[keys[i+1]] = data_list[i]
        fnname, vname = names[1], '1'#.split('_v')
        if name: assert(name == fnname)
        else: name = fnname
        params1 = {}
        for t in names[2:]:
            a, b = t.split("=")
            params1[a]=eval(b)
        if params: assert(params == params1)
        else: params = params1
        version_to_data[vname] = data_map
    if name not in function_name_to_data: function_name_to_data[name] = []
    function_name_to_data[name].append([params, version_to_data])

# function_name_to_data is {
#     function_name: [
#         { parameter: value, ... },
#         { version: { metric: time/value }}
#     ]
# }

# Horrible code, but it takes a small enough time compared to actual benchmark
colors = {
    "1": 'g',
    "vlad2305m": 'g',
}
for name, pvlist in function_name_to_data.items():
    paramc = {}
    for p, _ in pvlist:
        for k, v in p.items():
            if k not in paramc: paramc[k] = []
            if v not in paramc[k]: paramc[k].append(v)
    maxpv = max(list(map(lambda x: len(x), paramc.values())))
    primaryp = list(filter(lambda x: len(x[1]) == maxpv, paramc.items()))[0][0]
    #secondaryp = list(filter(lambda x: x != primaryp, paramc.keys()))[0]
    for k, v in paramc.items(): v.sort()

    versions = []
    for _, v in pvlist:
        for i in v.keys():
            if i not in versions: versions.append(i)

    exclude_metric = ['max', 'min', 'p75', 'p99', 'p995', 'p999', 'name', 'hz', 'rme', 'samples']
    width = len(data_keys)-len(exclude_metric)
    height = 1#len(paramc[secondaryp])

    for is_x_log, is_t_log in logplots_x_t:
        fig = plt.figure()#(figsize=[3*width, 1.5*height])
        #fig.suptitle(f"Performance of {name}")
        cheight = -1
        for paramv in [1]:#paramc[secondaryp]:
            cheight += 1
            cwidth = -1
            for metric in data_keys:
                if metric in exclude_metric: continue
                cwidth += 1
                ax = plt.subplot2grid((height, width), (cheight, cwidth), fig=fig)
                #if cheight == 0:
                    #ax.set_title(metric)
                ax.set_xlabel(f"log({primaryp})" if is_x_log else primaryp)
                yls = "log(time), log(ms)" if is_t_log else "time, ms"
                if cwidth == 0:
                    ax.set_ylabel(f"{yls}")
                else:
                    ax.set_ylabel(yls)
                for ver in versions:
                    x, y, yerr = [], [], []
                    c, ce = 0, len(paramc[primaryp])
                    for i in paramc[primaryp]:
                        c+=1
                        found = list(filter(lambda z: z[0][primaryp]==i, pvlist))
                        if found: found = list(filter(lambda z: z[0]==ver, found[0][1].items()))
                        if found:
                            data_list = found[0][1]
                            iy = data_list[metric]
                            if is_x_log:
                                x.append(log10(i))
                            else:
                                x.append(i)
                            if is_t_log:
                                y.append(log10(iy))
                                dy = iy*data_list['rme']/100
                                yerr.append((log10(iy+dy)-log10(iy-dy))/2)
                            else:
                                y.append(iy)
                                dy = iy*data_list['rme']/100
                                yerr.append(dy)
                        elif c==1 or c==ce:
                            x.append(log2(i) if is_x_log else i)
                            y.append(0)
                            yerr.append(0)
                    #print(x,y, yerr,ver,paramv, metric, paramc[primaryp])
                    fmt = '.-'
                    if ver in colors: fmt+=colors[ver]
                    ax.errorbar(x,y,yerr if errorbars else [0]*len(y),[0]*len(x),fmt, label=ver)
                if not is_t_log: ax.set_ylim(bottom=0)
                #ax.legend(fontsize="5")
        print(f"plot {name}{'_xlog' if is_x_log else ''}{'_tlog' if is_t_log else ''}")
        plt.tight_layout(pad=0.4, w_pad=0.5, h_pad=1.0)
        plt.draw()
        fig.savefig(f"{name}{'_xlog' if is_x_log else ''}{'_tlog' if is_t_log else ''}_bench_plot.png")

plt.show()
