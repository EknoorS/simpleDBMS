# @author Petar Vitorac
# @date 2024-12-12

import matplotlib.pyplot as plt
import numpy as np
from math import log10
import json
from collections import defaultdict

# x_data = [100, 300, 1000, 3000, 10000, 30000, 100000, 300000, 1000000]
x_data = [1, 200000, 400000, 600000, 800000, 1000000]

y_datas = dict()


with open('results-bulk.json', 'r') as file:
    data = json.load(file)

data = [item for sublist in list(map(lambda group : group["benchmarks"], data["files"][0]["groups"])) for item in sublist]


for entry in data:
    [name, x] = entry['name'].split(' ')
    mean = float(entry['mean'])
    y_datas[name] = y_datas.get(name, [None]*len(x_data))
    y_datas[name][x_data.index(int(x))] = mean

grouped_data = defaultdict(dict)

for key, values in y_datas.items():
    prefix, suffix = key.split('_', 1)  # Split into prefix and the rest
    suffix = ', key length = '.join(suffix.split('_'))
    grouped_data[prefix][suffix] = values

grouped_data = dict(grouped_data)
print(grouped_data)

for groupName in grouped_data:
    group = grouped_data[groupName]

    

    # Define your color scheme (matching the script)
    colors = ['g', 'r', 'b', 'black']
    # Plot configuration
    fig, ax = plt.subplots()

    # Use log scale for X and/or Y axis if needed
    is_x_log = False #(groupName in ["get", "insertremove", "next-nohint", "prev-nohint"])
    is_y_log = False
    if is_x_log:
        ax.set_xscale('log')
        #ax.set_xlabel("log(Number of keys)")
        ax.set_xlabel("Number of keys")
    else:
        ax.set_xlabel("Number of keys")

    if is_y_log:
        ax.set_yscale('log')
        ax.set_ylabel("log(Execution time (ms))")
    else:
        ax.set_ylabel("Execution time (ms)")

    color = 0
    for labelName in group:
        y_data = group[labelName]
        if 'prev' in groupName or 'next' in groupName:
            y_data = list(map(lambda x : x/100, y_data))
        if groupName == 'insertremove':
            y_data = list(map(lambda x: x/4, y_data))
        # Plot data without error bars
        ax.plot(
            x_data,
            y_data,
            '.-',  # Line style and marker
            color=colors[color],
            label=labelName
        )
        color += 1

    # Add legend and grid
    ax.legend(fontsize="small")
    ax.grid(True, which="both", linestyle="--", linewidth=0.5)

    # Tight layout for better spacing
    plt.tight_layout(pad=0.4, w_pad=0.5, h_pad=1.0)

    # Save the figure if needed
    fig.savefig(groupName + "-bench_plot.png")

    # Show the plot
    plt.show()
