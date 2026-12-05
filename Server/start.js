const { AutoScalingClient, UpdateAutoScalingGroupCommand, DescribeAutoScalingGroupsCommand } = require("@aws-sdk/client-auto-scaling");


const REGION = "ap-south-1"; // Change to your AWS region
const ASG_NAME = "wazzup"; // Replace with your ASG name

const asgClient = new AutoScalingClient({ region: REGION });



// Set queue size manually (change this value to test different cases)
const que = 1; // Change to 10 or any value to test scaling logic

// Function to get desired capacity of ASG
const getDesiredCapacity = async () => {
    try {
        const command = new DescribeAutoScalingGroupsCommand({ AutoScalingGroupNames: [ASG_NAME] });
        const data = await asgClient.send(command);
        return data.AutoScalingGroups[0]?.DesiredCapacity ?? 0;
    } catch (error) {
        console.error("Error getting ASG desired capacity:", error);
        return null;
    }
};

// Function to update desired capacity of ASG
const updateDesiredCapacity = async (newCapacity) => {
    try {
        const command = new UpdateAutoScalingGroupCommand({
            AutoScalingGroupName: ASG_NAME,
            DesiredCapacity: newCapacity,
        });
        await asgClient.send(command);
        console.log(`Updated ASG Desired Capacity to ${newCapacity}`);
    } catch (error) {
        console.error("Error updating ASG:", error);
    }
};

// Function to check queue and update ASG
const manageScaling = async (queueLength) => {
    console.log('Queue Leng',queueLength)
    const desiredCapacity = await getDesiredCapacity();
    if (desiredCapacity === null) return;

    console.log(`Queue Size: ${que}, Desired Capacity: ${desiredCapacity}`);

    if (queueLength < que) {
        if (desiredCapacity === 0) {
            console.log("No need for extra instances.");
        } else {
            console.log("Scaling down... Setting desired instances to 0");
            await updateDesiredCapacity(0);
        }
    } else if (queueLength >= que) {
        if (desiredCapacity > 0) {
            console.log("No need to make any changes.");
        } else {
            console.log("Scaling up... Setting desired instances to 1");
            await updateDesiredCapacity(1);
        }
    }
};

module.exports = manageScaling;



